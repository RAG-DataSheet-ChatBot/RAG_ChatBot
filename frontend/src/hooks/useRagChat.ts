// 문서 업로드 상태 + 채팅 상태를 관리하는 커스텀 훅 (FastAPI 백엔드 연동)
// 방 하나 = 데이터시트 하나. 파일을 올리면 방을 만들고 업로드한 뒤, 처리 완료(ready)까지 폴링한다.
// 질문은 현재 선택된(활성) 데이터시트의 방으로 보낸다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  askQuestion,
  createMessage,
  createRoom,
  deleteRoom,
  getDocument,
  listDocuments,
  listMessages,
  setAlias,
  setFavorite,
  uploadDocument,
} from "../lib/api";
import type { ChatMessage, SourceDocument } from "../types";

const POLL_INTERVAL_MS = 2000;
// 그룹 목록은 다른 멤버가 올리거나 지울 수 있어 주기적으로 다시 읽는다
const GROUP_REFRESH_MS = 10000;
// 그룹 대화는 다른 멤버의 질문이 보이도록 더 자주 읽는다
const GROUP_CHAT_REFRESH_MS = 4000;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "처리 실패");

/**
 * 서버 대화를 화면의 대화에 합친다.
 * 방금 보낸 메시지는 화면의 id 를 유지한다 (오른쪽에 열어 둔 답변이 닫히지 않게).
 * 새로 달라진 것이 없으면 기존 배열을 그대로 돌려줘 스크롤이 움직이지 않는다.
 */
function mergeMessages(local: ChatMessage[], server: ChatMessage[]): ChatMessage[] {
  const unmatched = new Set(local);
  const merged = server.map((s) => {
    const match =
      local.find((l) => unmatched.has(l) && l.id === s.id) ??
      local.find(
        (l) =>
          unmatched.has(l) &&
          l.role === s.role &&
          l.content === s.content &&
          Math.abs(l.createdAt - s.createdAt) < 5 * 60_000,
      );
    if (!match) return s;
    unmatched.delete(match);
    return { ...s, id: match.id };
  });
  // 서버에 저장되지 않은 것(오류 안내 등)은 남긴다
  const next = [...merged, ...unmatched].sort((a, b) => a.createdAt - b.createdAt);
  const same = next.length === local.length && next.every((m, i) => m.id === local[i].id);
  return same ? local : next;
}

/** groupId 를 주면 그 그룹의 문서, 없으면 내 개인 문서를 다룬다 */
export function useRagChat(groupId?: string) {
  const [documents, setDocuments] = useState<SourceDocument[]>([]);
  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, ChatMessage[]>>({});
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [isAnswering, setIsAnswering] = useState(false);
  const polling = useRef(new Set<string>());
  const loadedRooms = useRef(new Set<string>());
  const answering = useRef(false);

  const patchDoc = useCallback((id: string, patch: Partial<SourceDocument>) => {
    setDocuments((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }, []);

  /** ready / error 가 될 때까지 문서 상태를 주기적으로 조회 */
  const pollUntilDone = useCallback(
    async (docId: string) => {
      if (polling.current.has(docId)) return;
      polling.current.add(docId);
      try {
        for (;;) {
          const doc = await getDocument(docId);
          patchDoc(docId, doc);
          if (doc.status === "ready" || doc.status === "error") return;
          await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        }
      } catch (e) {
        patchDoc(docId, { status: "error", errorMessage: errMsg(e) });
      } finally {
        polling.current.delete(docId);
      }
    },
    [patchDoc],
  );

  // 새로고침해도 서버에 있는 문서를 다시 불러온다
  useEffect(() => {
    const load = () =>
      listDocuments(groupId)
        .then((docs) => {
          const withRoom = docs.filter((d) => d.roomId);
          // 업로드 중인 임시 항목은 서버 목록에 없으므로 남겨 둔다
          setDocuments((prev) => [...prev.filter((d) => d.id.startsWith("tmp-")), ...withRoom]);
          setActiveDocId((cur) =>
            cur && (cur.startsWith("tmp-") || withRoom.some((d) => d.id === cur))
              ? cur
              : (withRoom.find((d) => d.status === "ready")?.id ?? withRoom[0]?.id ?? null),
          );
          withRoom.filter((d) => d.status !== "ready" && d.status !== "error").forEach((d) => void pollUntilDone(d.id));
        })
        .catch(() => {
          /* 백엔드가 꺼져 있으면 빈 상태로 시작 */
        });

    void load();
    if (!groupId) return;
    const timer = setInterval(() => void load(), GROUP_REFRESH_MS);
    return () => clearInterval(timer);
  }, [groupId, pollUntilDone]);

  const activeDoc = useMemo(() => documents.find((d) => d.id === activeDocId) ?? null, [documents, activeDocId]);
  const hasReadyDocument = activeDoc?.status === "ready";
  const messages = activeDoc?.roomId ? (messagesByRoom[activeDoc.roomId] ?? []) : [];

  // 방을 처음 열 때 서버에 저장된 대화를 불러온다
  const activeRoomId = activeDoc?.roomId;
  useEffect(() => {
    if (groupId || !activeRoomId || loadedRooms.current.has(activeRoomId)) return;
    loadedRooms.current.add(activeRoomId);
    listMessages(activeRoomId)
      .then((history) => {
        // 불러오는 사이에 보낸 메시지가 있으면 그 앞에 붙인다
        setMessagesByRoom((prev) => ({ ...prev, [activeRoomId]: [...history, ...(prev[activeRoomId] ?? [])] }));
      })
      .catch(() => {
        loadedRooms.current.delete(activeRoomId); // 다음에 다시 열면 재시도
      });
  }, [groupId, activeRoomId]);

  // 그룹 방은 다른 멤버가 주고받은 대화를 주기적으로 가져온다
  useEffect(() => {
    if (!groupId || !activeRoomId) return;
    const refresh = () =>
      listMessages(activeRoomId)
        .then((history) => {
          // 내 답변을 기다리는 동안에는 건너뛴다 (질문이 두 번 보이지 않게)
          if (answering.current) return;
          setMessagesByRoom((prev) => {
            const local = prev[activeRoomId] ?? [];
            const next = mergeMessages(local, history);
            return next === local ? prev : { ...prev, [activeRoomId]: next };
          });
        })
        .catch(() => undefined);
    void refresh();
    const timer = setInterval(() => void refresh(), GROUP_CHAT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [groupId, activeRoomId]);

  /** 파일마다 방을 만들어 업로드하고 처리 상태를 폴링 */
  const addFiles = useCallback(
    (files: FileList | File[]) => {
      for (const file of Array.from(files)) {
        const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        // 서버 목록과 같이 최신순 — 새 파일은 맨 위에
        setDocuments((prev) => [
          { id: tempId, name: file.name, sizeBytes: file.size, pageCount: 0, status: "parsing", chunkCount: 0 },
          ...prev,
        ]);
        setActiveDocId((cur) => cur ?? tempId);

        (async () => {
          let roomId: string | null = null;
          try {
            roomId = (await createRoom(file.name, groupId)).id;
            const doc = await uploadDocument(file, roomId);
            // 주기적 새로고침이 먼저 가져왔을 수 있어 같은 문서는 하나만 남긴다
            setDocuments((prev) => prev.filter((d) => d.id !== doc.id).map((d) => (d.id === tempId ? doc : d)));
            setActiveDocId((cur) => (cur === tempId ? doc.id : cur));
            void pollUntilDone(doc.id);
          } catch (e) {
            patchDoc(tempId, { status: "error", errorMessage: errMsg(e) });
            if (roomId) void deleteRoom(roomId).catch(() => undefined); // 빈 방 정리
          }
        })();
      }
    },
    [groupId, pollUntilDone, patchDoc],
  );

  const removeDocument = useCallback(
    (docId: string) => {
      const doc = documents.find((d) => d.id === docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      setActiveDocId((cur) => (cur === docId ? (documents.find((d) => d.id !== docId)?.id ?? null) : cur));
      // 방 삭제(cascade)로 PDF·청크·벡터까지 함께 지운다
      if (doc?.roomId) void deleteRoom(doc.roomId).catch(() => undefined);
    },
    [documents],
  );

  /** 화면을 먼저 바꾸고, 서버 저장에 실패하면 되돌린다 */
  const toggleFavorite = useCallback(
    (docId: string) => {
      const doc = documents.find((d) => d.id === docId);
      if (!doc) return;
      const favorite = !doc.favorite;
      patchDoc(docId, { favorite });
      void setFavorite(docId, favorite).catch(() => patchDoc(docId, { favorite: !favorite }));
    },
    [documents, patchDoc],
  );

  const renameDocument = useCallback(
    (docId: string, alias: string) => {
      const previous = documents.find((d) => d.id === docId)?.alias;
      patchDoc(docId, { alias: alias || null });
      void setAlias(docId, alias).catch(() => patchDoc(docId, { alias: previous }));
    },
    [documents, patchDoc],
  );

  /** 질문 → 활성 방의 /api/chat (검색 + 답변 생성은 서버에서) */
  const sendMessage = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      const roomId = activeDoc?.roomId;
      if (!trimmed || isAnswering || !roomId || !hasReadyDocument) return;

      const push = (m: ChatMessage) => setMessagesByRoom((prev) => ({ ...prev, [roomId]: [...(prev[roomId] ?? []), m] }));
      answering.current = true;
      push(createMessage("user", trimmed));
      setIsAnswering(true);
      try {
        const { answer, citations } = await askQuestion(roomId, trimmed);
        push(createMessage("assistant", answer, citations));
      } catch (e) {
        push(createMessage("assistant", `답변을 가져오지 못했습니다: ${errMsg(e)}`));
      } finally {
        answering.current = false;
        setIsAnswering(false);
      }
    },
    [activeDoc, isAnswering, hasReadyDocument],
  );

  return {
    documents,
    messages,
    isAnswering,
    hasReadyDocument,
    activeDocId,
    selectDocument: setActiveDocId,
    addFiles,
    removeDocument,
    toggleFavorite,
    renameDocument,
    sendMessage,
  };
}

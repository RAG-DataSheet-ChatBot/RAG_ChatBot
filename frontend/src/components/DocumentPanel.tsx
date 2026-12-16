// 작업 화면 좌측 패널 — 업로드된 데이터시트 목록과 인덱싱 진행 상태를 보여준다
import { useState } from "react";
import { AlertCircle, CheckCircle2, FileText, Loader2, Pencil, Star, Trash2 } from "lucide-react";
import type { SourceDocument } from "../types";
import { AliasField } from "./AliasField";

export type DocFilter = "all" | "favorites";

interface DocumentPanelProps {
  documents: SourceDocument[];
  activeDocId: string | null;
  onSelect: (docId: string) => void;
  onRemove: (docId: string) => void;
  filter: DocFilter;
  onFilterChange: (filter: DocFilter) => void;
  onToggleFavorite: (docId: string) => void;
  onRename: (docId: string, alias: string) => void;
}

const STATUS_LABEL: Record<SourceDocument["status"], string> = {
  parsing: "텍스트 추출 중",
  chunking: "문서 분할 중",
  embedding: "벡터 임베딩 생성 중",
  ready: "분석 완료",
  error: "처리 실패",
};

function StatusBadge({ status }: { status: SourceDocument["status"] }) {
  if (status === "ready") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-600">
        <CheckCircle2 size={13} /> {STATUS_LABEL[status]}
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-600">
        <AlertCircle size={13} /> {STATUS_LABEL[status]}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-600">
      <Loader2 size={13} className="animate-spin" /> {STATUS_LABEL[status]}
    </span>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export function DocumentPanel({
  documents,
  activeDocId,
  onSelect,
  onRemove,
  filter,
  onFilterChange,
  onToggleFavorite,
  onRename,
}: DocumentPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  /** 삭제 확인을 기다리는 문서 */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const confirmDoc = documents.find((d) => d.id === confirmId);
  const favorites = documents.filter((d) => d.favorite);
  const visible = filter === "favorites" ? favorites : documents;
  const tabs: { key: DocFilter; label: string; count: number }[] = [
    { key: "all", label: "전체 문서", count: documents.length },
    { key: "favorites", label: "즐겨찾기 문서", count: favorites.length },
  ];

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-ink-100 bg-white">
      <div className="relative flex items-center justify-center border-b border-ink-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-ink-900">업로드된 데이터시트</h2>
        <span className="absolute right-5 text-xs text-ink-400">{visible.length}개</span>
      </div>

      <div className="flex gap-1 px-4 pt-3 text-xs font-medium">
        {tabs.map(({ key, label, count }) => (
          <button
            key={key}
            onClick={() => onFilterChange(key)}
            aria-pressed={filter === key}
            className={`flex-1 rounded-full py-1.5 transition-colors ${
              filter === key ? "bg-brand-500 text-white" : "bg-ink-50 text-ink-500 hover:text-brand-500"
            }`}
          >
            {label} {count}
          </button>
        ))}
      </div>

      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {visible.length === 0 && (
          <p className="py-6 text-center text-xs text-ink-400">
            즐겨찾기한 문서가 없습니다.
            <br />
            문서의 별 아이콘을 눌러 추가하세요.
          </p>
        )}
        <ul className="space-y-2">
          {visible.map((doc) => (
            <li
              key={doc.id}
              onClick={() => onSelect(doc.id)}
              className={`group cursor-pointer rounded-xl border p-3 transition-colors hover:border-brand-200 ${
                doc.id === activeDocId ? "border-brand-400 bg-brand-50/40" : "border-ink-100"
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-500">
                  <FileText size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <AliasField
                    name={doc.name}
                    alias={doc.alias}
                    isEditing={editingId === doc.id}
                    onSave={(alias) => onRename(doc.id, alias)}
                    onClose={() => setEditingId(null)}
                  />
                  <p className="text-xs text-ink-400">
                    {formatSize(doc.sizeBytes)}
                    {doc.pageCount > 0 && ` · ${doc.pageCount}페이지`}
                    {doc.status === "ready" && ` · 청크 ${doc.chunkCount}개`}
                  </p>
                  <div className="mt-2">
                    <StatusBadge status={doc.status} />
                  </div>
                  {doc.status === "error" && doc.errorMessage && (
                    <p className="mt-1 text-xs text-red-500">{doc.errorMessage}</p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(doc.id);
                    }}
                    disabled={doc.id.startsWith("tmp-")} // 업로드가 끝나기 전에는 서버에 문서가 없다
                    className={`rounded-lg p-1 transition-colors hover:bg-amber-50 hover:text-amber-500 disabled:opacity-40 ${
                      doc.favorite ? "text-amber-500" : "text-ink-300"
                    }`}
                    aria-label={doc.favorite ? "즐겨찾기 해제" : "즐겨찾기 추가"}
                    aria-pressed={!!doc.favorite}
                  >
                    <Star size={15} fill={doc.favorite ? "currentColor" : "none"} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingId(doc.id);
                    }}
                    disabled={doc.id.startsWith("tmp-")} // 업로드가 끝나기 전에는 서버에 문서가 없다
                    className="rounded-lg p-1 text-ink-300 opacity-0 transition-opacity hover:bg-brand-50 hover:text-brand-500 focus-visible:opacity-100 group-hover:opacity-100"
                    aria-label={doc.alias ? "지정한 이름 수정" : "이름 지정"}
                    title={doc.alias ? "지정한 이름 수정" : "이름 지정"}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    hidden={doc.canDelete === false}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmId(doc.id);
                    }}
                    className="rounded-lg p-1 text-ink-300 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-500 group-hover:opacity-100"
                    aria-label="문서 삭제"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      {confirmDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/40 px-4"
          onClick={() => setConfirmId(null)}
          onKeyDown={(e) => e.key === "Escape" && setConfirmId(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-doc-title"
            aria-describedby="delete-doc-desc"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="delete-doc-title" className="text-base font-bold text-ink-900">
              문서를 삭제할까요?
            </h2>
            <p className="mt-2 break-all text-sm font-medium text-ink-700">{confirmDoc.alias || confirmDoc.name}</p>
            <p id="delete-doc-desc" className="mt-1 text-xs text-ink-500">
              PDF와 이 문서의 대화 내용이 모두 지워지고 되돌릴 수 없습니다.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                autoFocus
                onClick={() => setConfirmId(null)}
                className="rounded-full border border-ink-200 px-4 py-2 text-sm font-medium text-ink-600 hover:border-ink-300"
              >
                취소
              </button>
              <button
                onClick={() => {
                  onRemove(confirmDoc.id);
                  setConfirmId(null);
                }}
                className="rounded-full bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600"
              >
                삭제
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

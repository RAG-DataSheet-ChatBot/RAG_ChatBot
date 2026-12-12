// 앱 루트 컴포넌트
// - viewMode: "home"은 메인(랜딩), "documents"는 데이터시트 목록+채팅(문서가 없으면 랜딩), "mypage"는 마이페이지,
//   "group"은 그룹 데이터시트 목록
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Navbar } from "./components/Navbar";
import { Landing } from "./components/Landing";
import { Footer } from "./components/Footer";
import { WorkspaceLayout } from "./components/WorkspaceLayout";
import { MyPage } from "./components/MyPage";
import { AddFileButton } from "./components/AddFileButton";
import { AuthModal, type AuthMode } from "./components/AuthModal";
import { DocumentSearch } from "./components/DocumentSearch";
import { GroupPage } from "./components/GroupPage";
import { GroupSection } from "./components/GroupSection";
import { InviteModal } from "./components/InviteModal";
import { NotificationBell } from "./components/NotificationBell";
import type { DocFilter } from "./components/DocumentPanel";
import { useRagChat } from "./hooks/useRagChat";
import { useAuth } from "./hooks/useAuth";
import { useGroups } from "./hooks/useGroups";
import type { Group } from "./types";

type ViewMode = "home" | "documents" | "mypage" | "group";

function App() {
  const { user, isAuthLoading } = useAuth();
  const {
    documents,
    messages,
    isAnswering,
    hasReadyDocument,
    activeDocId,
    selectDocument,
    addFiles,
    removeDocument,
    toggleFavorite,
    renameDocument,
    sendMessage,
  } = useRagChat();

  const [viewMode, setViewMode] = useState<ViewMode>("home");
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  /** 로그인 창 위에 보여줄 안내 */
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const requireLogin = () => {
    setAuthNotice("로그인해야 쓸 수 있어요. 회원가입 후 이용해 주세요.");
    setAuthMode("signup");
  };

  const closeAuth = () => {
    setAuthMode(null);
    setAuthNotice(null);
  };

  const { groups, invites, createGroup, inviteToGroup, acceptInvite, declineInvite, exitGroup } = useGroups(!!user);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  /** 초대 창: "new"는 새 그룹, Group은 그 그룹에 추가 초대 */
  const [inviteTarget, setInviteTarget] = useState<Group | "new" | null>(null);
  const activeGroup = groups.find((g) => g.id === activeGroupId);

  const openGroup = (groupId: string) => {
    setActiveGroupId(groupId);
    setViewMode("group");
  };

  // 새 그룹을 만들면 바로 그 그룹의 데이터시트 목록을 연다
  const submitInvite = async (name: string, emails: string[]) => {
    if (inviteTarget === "new") openGroup((await createGroup(name, emails)).id);
    else if (inviteTarget) await inviteToGroup(inviteTarget.id, emails);
    setInviteTarget(null);
  };

  // 화면을 옮기면 항상 맨 위부터 보여준다
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [viewMode]);

  const hasDocuments = documents.length > 0;
  const [docFilter, setDocFilter] = useState<DocFilter>("all");

  // 즐겨찾기를 고르면, 채팅창도 즐겨찾기한 문서를 보여주도록 선택을 옮긴다
  const showDocuments = (filter: DocFilter) => {
    setDocFilter(filter);
    setViewMode("documents");
    const favorites = documents.filter((d) => d.favorite);
    if (filter === "favorites" && favorites.length > 0 && !favorites.some((d) => d.id === activeDocId)) {
      selectDocument(favorites[0].id);
    }
  };

  // 업로드는 로그인해야 가능. 비로그인이면 로그인 창을 띄운다
  const handleLandingUpload = (files: FileList | File[]) => {
    if (!user) return requireLogin();
    addFiles(files);
    showDocuments("all");
  };

  // 세션 쿠키 유효성을 서버에 확인하는 동안, 로그아웃 상태 UI가 먼저 번쩍이는 것을 방지
  if (isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-50">
        <Loader2 className="animate-spin text-brand-500" size={28} />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar
        onGoHome={() => setViewMode("home")}
        onOpenAuth={(mode) => setAuthMode(mode)}
        onGoMyPage={() => (user ? setViewMode("mypage") : setAuthMode("login"))}
        notifications={<NotificationBell invites={invites} onAccept={acceptInvite} onDecline={declineInvite} />}
      />

      {viewMode === "mypage" && user ? (
        <main className="flex-1 bg-ink-50">
          <MyPage
            user={user}
            documentCount={documents.length}
            favoriteCount={documents.filter((d) => d.favorite).length}
            onBack={() => setViewMode("home")}
            onOpenDocuments={showDocuments}
          >
            <GroupSection
              groups={groups}
              onCreate={() => setInviteTarget("new")}
              onOpen={openGroup}
              onInvite={setInviteTarget}
              onExit={exitGroup}
            />
          </MyPage>
        </main>
      ) : viewMode === "group" && activeGroup ? (
        <main className="flex flex-1 flex-col bg-ink-50 py-4 sm:py-6">
          <GroupPage key={activeGroup.id} group={activeGroup} onBack={() => setViewMode("mypage")} />
        </main>
      ) : viewMode === "documents" && hasDocuments ? (
        <main className="flex flex-1 flex-col bg-ink-50 py-4 sm:py-6">
          <WorkspaceLayout
            toolbar={
              <>
                {/* 파일 추가는 아래 목록 패널(280px)의 가운데에, 검색창은 채팅 영역 오른쪽 끝에 맞춘다 */}
                <div className="flex shrink-0 justify-center sm:w-[280px]">
                  <AddFileButton onAddFiles={addFiles} />
                </div>
                <DocumentSearch
                  documents={documents}
                  onOpen={(docId) => {
                    showDocuments("all");
                    selectDocument(docId);
                  }}
                />
              </>
            }
            documents={documents}
            messages={messages}
            isAnswering={isAnswering}
            hasReadyDocument={hasReadyDocument}
            activeDocId={activeDocId}
            onSelectDocument={selectDocument}
            onRemoveDocument={removeDocument}
            onSend={sendMessage}
            filter={docFilter}
            onFilterChange={showDocuments}
            onToggleFavorite={toggleFavorite}
            onRename={renameDocument}
          />
        </main>
      ) : (
        <main className="flex-1">
          <Landing
            onFilesSelected={handleLandingUpload}
            onRequireLogin={user ? undefined : requireLogin}
            onShowDocuments={hasDocuments ? () => showDocuments("all") : undefined}
          />
        </main>
      )}

      <Footer />

      {inviteTarget && (
        <InviteModal
          group={inviteTarget === "new" ? null : inviteTarget}
          onClose={() => setInviteTarget(null)}
          onSubmit={submitInvite}
        />
      )}

      {authMode && (
        <AuthModal
          mode={authMode}
          notice={authNotice}
          onModeChange={setAuthMode}
          onClose={closeAuth}
          onSuccess={closeAuth}
        />
      )}
    </div>
  );
}

/** 사용자가 바뀌면 App 을 새로 만들어, 이전 사용자의 문서·대화가 화면에 남지 않게 한다 */
function Root() {
  const { user } = useAuth();
  return <App key={user?.id ?? "guest"} />;
}

export default Root;

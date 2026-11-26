import { Projects } from "./projects";
import { Header, Icon, go } from "./ui";

export function Archive({
  onProjectCreated,
}: {
  onProjectCreated?: () => void;
}) {
  return (
    <>
      <Header title="프로젝트 관리">
        <div className="header-actions">
          <button
            className="icon-button"
            aria-label="새 기록 추가"
            onClick={() => go("/records/new")}
          >
            <Icon name="plus" />
          </button>
        </div>
      </Header>
      <main className="page-content">
        <Projects onCreated={onProjectCreated} />
      </main>
    </>
  );
}

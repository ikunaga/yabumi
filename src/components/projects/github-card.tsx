import { ButtonLink, NotReadyButton } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";

// プロジェクトの設定の「GitHub」（任意）。アプリと Web のサービスのときだけ出す（isDevProject）。
// 前はホームの下の 1 行だった入口を、ここに移した（2026-12-30 オーナーの了承。ホームから横長の帯をなくす）
export function GithubCard({ projectId, repo, configured }: { projectId: string; repo: string | null; configured: boolean }) {
  return (
    <div id="github" className="scroll-mt-20">
      <Card>
        <CardHeader title="GitHub" action="つながなくても使えます" />
        <div className="flex flex-col items-start gap-3 px-6 pb-5 text-sm max-sm:px-4 max-sm:pb-4">
          {repo ? (
            <p>
              つないだリポジトリ: <b className="wrap-anywhere">{repo}</b>
            </p>
          ) : (
            <p className="text-muted">つなぐと、AI がリポジトリを読みます。アプリやサービスの紹介文と、投稿のネタを下書きします。GitHub には書き込みません。</p>
          )}
          {configured ? (
            <ButtonLink variant="secondary" size="sm" href={`/projects/${projectId}/github`}>
              {repo ? "GitHub の設定へ" : "GitHub をつなぐ"} →
            </ButtonLink>
          ) : (
            <NotReadyButton variant="secondary" size="sm">
              GitHub をつなぐ
            </NotReadyButton>
          )}
        </div>
      </Card>
    </div>
  );
}

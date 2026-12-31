import { unreachableMessage } from "@/lib/sns/unreachable";

// GitHub の REST API（https://docs.github.com/en/rest）。トークンは呼ぶ側が渡す

export const GITHUB_API = "https://api.github.com";

export class GitHubApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GitHubApiError";
  }
}

async function gh<T>(token: string, path: string, init: RequestInit & { accept?: string } = {}): Promise<T> {
  const { accept, ...rest } = init;
  const res = await fetch(path.startsWith("https://") ? path : `${GITHUB_API}${path}`, {
    ...rest,
    cache: "no-store",
    headers: {
      Accept: accept ?? "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "yabumi",
      ...(rest.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new GitHubApiError(body.message ?? unreachableMessage("GitHub"), res.status);
  }
  if (accept === "application/vnd.github.raw") return (await res.text()) as T;
  return (await res.json()) as T;
}

// App のインストールを外す（退会のとき）。App の JWT で呼ぶ。成功すると 204 で本文がない
export async function deleteInstallation(appJwt: string, installationId: number): Promise<void> {
  const res = await fetch(`${GITHUB_API}/app/installations/${installationId}`, {
    method: "DELETE",
    cache: "no-store",
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${appJwt}`, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "yabumi" },
  });
  // 404 はすでに外されている
  if (!res.ok && res.status !== 404) throw new GitHubApiError(`GitHub App のインストールを外せませんでした（${res.status}）`, res.status);
}

// インストールのトークン（1 時間）。読むリポジトリと権限を絞って発行する
export async function createInstallationToken(appJwt: string, installationId: number, repositoryIds?: number[]): Promise<string> {
  const body: Record<string, unknown> = { permissions: { contents: "read", metadata: "read" } };
  if (repositoryIds) body.repository_ids = repositoryIds;
  const json = await gh<{ token: string }>(appJwt, `/app/installations/${installationId}/access_tokens`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return json.token;
}

// 利用者の認可コード → 利用者のトークン（インストールが本人のものか確かめるためだけに使い、保存しない）
export async function exchangeUserCode(clientId: string, clientSecret: string, code: string): Promise<string> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "yabumi" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!res.ok || !json.access_token) throw new GitHubApiError(json.error_description ?? "GitHub の認可に失敗しました", res.status);
  return json.access_token;
}

export type Installation = { id: number; account: { id: number; login: string; type: string }; app_id: number };

// 利用者が使える、この App のインストール
export async function listUserInstallations(userToken: string): Promise<Installation[]> {
  const json = await gh<{ installations: Installation[] }>(userToken, "/user/installations?per_page=100");
  return json.installations;
}

export type GitHubUser = { id: number; login: string };

// 認可した利用者本人（インストール先が本人の個人アカウントかを見分けるため）
export async function getAuthenticatedUser(userToken: string): Promise<GitHubUser> {
  const json = await gh<GitHubUser>(userToken, "/user");
  return { id: json.id, login: json.login };
}

// インストールのリポジトリのうち、利用者本人が読めるもの（所有・共同作業者・組織のメンバーとしての権限があるもの）の ID
export async function listUserInstallationRepoIds(userToken: string, installationId: number): Promise<number[]> {
  const ids: number[] = [];
  for (let page = 1; page <= 10; page++) {
    const json = await gh<{ repositories: { id: number }[]; total_count: number }>(
      userToken,
      `/user/installations/${installationId}/repositories?per_page=100&page=${page}`,
    );
    ids.push(...json.repositories.map((r) => r.id));
    if (ids.length >= json.total_count || json.repositories.length === 0) break;
  }
  return ids;
}

export type Repo = { id: number; full_name: string; private: boolean; default_branch: string; description: string | null };

// インストールで読めるリポジトリ（利用者がインストールのときに選んだもの）
export async function listInstallationRepos(installationToken: string): Promise<Repo[]> {
  const repos: Repo[] = [];
  for (let page = 1; page <= 5; page++) {
    const json = await gh<{ repositories: Repo[]; total_count: number }>(installationToken, `/installation/repositories?per_page=100&page=${page}`);
    repos.push(...json.repositories);
    if (repos.length >= json.total_count || json.repositories.length === 0) break;
  }
  return repos;
}

export async function getRepo(token: string, fullName: string): Promise<Repo & { language: string | null; topics?: string[] }> {
  return gh(token, `/repos/${fullName}`);
}

export type TreeEntry = { path: string; type: "blob" | "tree" | "commit"; size?: number };

export async function getTree(token: string, fullName: string, branch: string): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
  const json = await gh<{ tree: TreeEntry[]; truncated: boolean }>(token, `/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  return { entries: json.tree, truncated: json.truncated };
}

export async function getFileText(token: string, fullName: string, path: string, ref: string): Promise<string> {
  const p = path.split("/").map(encodeURIComponent).join("/");
  return gh<string>(token, `/repos/${fullName}/contents/${p}?ref=${encodeURIComponent(ref)}`, { accept: "application/vnd.github.raw" });
}

export type CommitSummary = {
  sha: string;
  commit: { message: string; author: { date: string } | null; committer: { date: string } | null };
  author: { login: string; type?: string } | null;
  parents: { sha: string }[];
};

// 既定のブランチの、since 以降のコミット（新しい順）。Contents: Read で読める（docs/architecture.md の 4.10）
export async function listCommits(token: string, fullName: string, branch: string, since: Date, perPage = 100): Promise<CommitSummary[]> {
  const q = new URLSearchParams({ sha: branch, since: since.toISOString(), per_page: String(perPage) });
  return gh<CommitSummary[]>(token, `/repos/${fullName}/commits?${q}`);
}

export type CommitFile = { filename: string; status: string; additions: number; deletions: number; patch?: string };
export type CommitDetail = CommitSummary & { files?: CommitFile[] };

// 1 つのコミットの、変わったファイルと差分（patch）
export async function getCommit(token: string, fullName: string, sha: string): Promise<CommitDetail> {
  return gh<CommitDetail>(token, `/repos/${fullName}/commits/${encodeURIComponent(sha)}`);
}

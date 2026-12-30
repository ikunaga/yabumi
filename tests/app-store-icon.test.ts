// App Store のアイコンの取り込みの、URL の絞り込み（docs/architecture.md の 4.87）
import { describe, expect, it } from "vitest";
import { appStoreCountry, artworkUrl256 } from "@/lib/projects/app-store-icon";

describe("App Store のアイコンの URL", () => {
  it("Apple の画像のホストの https だけを、256 四方の JPEG の URL にする", () => {
    expect(artworkUrl256("https://is1-ssl.mzstatic.com/image/thumb/Purple/v4/ab/cd/AppIcon.png/512x512bb.jpg")).toBe("https://is1-ssl.mzstatic.com/image/thumb/Purple/v4/ab/cd/AppIcon.png/256x256bb.jpg");
    expect(artworkUrl256("https://is3-ssl.mzstatic.com/image/thumb/x/100x100bb.png?x=1#y")).toBe("https://is3-ssl.mzstatic.com/image/thumb/x/256x256bb.jpg");
  });
  it("ほかのホスト・http・ポートや認証の付いた URL・形の違う URL は使わない", () => {
    for (const bad of [
      "http://is1-ssl.mzstatic.com/image/thumb/x/512x512bb.jpg",
      "https://mzstatic.com.evil.example/image/thumb/x/512x512bb.jpg",
      "https://evilmzstatic.com/image/thumb/x/512x512bb.jpg",
      "https://is1-ssl.mzstatic.com:8443/image/thumb/x/512x512bb.jpg",
      "https://user:pass@is1-ssl.mzstatic.com/image/thumb/x/512x512bb.jpg",
      "https://is1-ssl.mzstatic.com/image/thumb/x/icon.jpg",
      "https://169.254.169.254/latest/512x512bb.jpg",
      "not a url",
      42,
      null,
    ]) expect(artworkUrl256(bad), String(bad)).toBeNull();
  });
  it("国は App Store の URL から読み、なければ jp", () => {
    expect(appStoreCountry("https://apps.apple.com/us/app/x/id1234567")).toBe("us");
    expect(appStoreCountry("https://apps.apple.com/app/x/id1234567")).toBe("jp");
  });
});

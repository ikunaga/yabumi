import type { Metadata } from "next";
import { InlineLink } from "@/components/ui/inline-link";
import { Bullets, Clauses, ExternalLink, LegalPage, LegalSection } from "@/components/legal/legal-page";
import { LEGAL, operatorLabel, orPending } from "@/lib/legal/info";

export const metadata: Metadata = {
  title: "利用規約",
  description: "yabumi を使うときの約束",
};

// オーナーに確かめてほしい点は docs/legal.md。データの扱いはプライバシーポリシー（/privacy）と docs/architecture.md の 4.14
export default function TermsPage() {
  const operator = operatorLabel();
  let n = 0;
  const next = () => ++n;

  return (
    <LegalPage
      doc="terms"
      title="利用規約"
      lead={
        <p>
          この規約は、yabumi（以下「本サービス」）を使うときの、利用者と運営者 {operator}（以下「運営者」）との約束です。登録する前にお読みください。登録した時点で、この規約と
          <InlineLink href="/privacy">
            プライバシーポリシー
          </InlineLink>
          に同意したものとします。
        </p>
      }
    >
      <LegalSection id="service" n={next()} title="本サービスでできること">
        <p>
          本サービスは、宣伝したい商品・サービス・作品・アプリなどがある人が、SNS で知ってもらうための道具です。アカウントの設計を AI と相談する、投稿の文面を作る、複数の SNS に投稿・予約する、（宣伝するものがアプリ・Web のサービスのとき）GitHub のリポジトリから紹介文や投稿のネタを作る、SNS・リンク先へのクリック・利用者が入れた成果（アプリのときはストア・課金）の数字を集めて見る、運用の悩みや数字の振り返りを AI と相談する、目標と週ごとのタスク（ロードマップ）を決める、決めた曜日と時刻に AI が投稿を作って送る（自動投稿）、などができます。使える SNS と機能は、画面に出ているものです。まだ使えない機能は「準備中」と出しています。
        </p>
      </LegalSection>

      <LegalSection id="account" n={next()} title="登録とアカウント">
        <Clauses
          items={[
            `本サービスは ${LEGAL.minAge} 歳以上の方が使えます。登録するときに、${LEGAL.minAge} 歳以上であることに同意していただきます。`,
            "登録には、本人のメールアドレスを使ってください。1 人で複数のアカウントを作ったり、アカウントを他の人に貸したり譲ったりしないでください。",
            "パスワードは自分で管理してください。他の人に使われたと気づいたときは、すぐにパスワードを変え、運営者に知らせてください。",
            "2 段階認証を有効にした方は、認証アプリを入れたスマホなども自分で管理してください。なくして 6 桁を入れられないときは、運営者が本人と確認できるまでログインできません。運営者は、登録のメールアドレスからの連絡などで本人と確認できたときに、2 段階認証を外します。",
            "運営者は、登録できる人を限ることがあります（招待した人だけ、など）。いまは、運営者が招待した方だけが使える試用の期間です。",
            "招待の申し込みを受けても、必ず招待するとは限りません。招待する時期や人数は、運営者が決めます。",
          ]}
        />
      </LegalSection>

      <LegalSection id="price" n={next()} title="料金">
        <Clauses
          items={[
            "いまは無料です（招待制の試用の間）。",
            "AI の利用（AI でつくる画像を含む）と、X への投稿・X の数字の読み取りには外部の費用がかかるため、利用者ごと・本サービス全体で、月の上限を設けています。上限に達すると、その月はその機能が使えなくなるか、手動で投稿する形に切り替わります（X の数字は、その月は読まなくなります）。AI でつくる画像は、ほかの AI とは別に、1 人あたりの枚数と本サービス全体の費用の上限を設けています。X の人気の投稿を探すのは、1 人 月 3 回（登録して 7 日までは月 1 回）と、本サービス全体の費用の上限があります。",
            "Google Play のつなぎなど、運営者の側の数に限りがある機能には、1 人あたり・本サービス全体での数や回数の上限があります。上限に達すると、しばらく新しくつなげなくなります。プロジェクトは、1 人 10 個まで作れます。10 個に達したら、使っていないプロジェクトを消すと、新しく作れます。投稿に添える動画は、長さ・大きさ・1 か月の本数・置いておける合計に上限があります。",
            "有料のプランを始めるときは、料金と内容を前もって知らせ、利用者が申し込んだときだけ料金がかかるようにします。黙って有料に切り替えることはしません。",
          ]}
        />
      </LegalSection>

      <LegalSection id="sns" n={next()} title="SNS・GitHub・ストアとの連携">
        <Clauses
          items={[
            "SNS（Threads、X、Instagram、Facebook ページ、TikTok、YouTube）と GitHub は、各社の公式の認可の仕組みでつなぎます。本サービスは、各社の ID やパスワードを預かりません。",
            "本サービスは、利用者が「送る」「予約」を押したものだけを、利用者のアカウントから投稿します。利用者が確認していない文面を、本サービスが勝手に投稿することはありません。",
            <>
              利用者は、つないだ SNS と GitHub の規約を守ってください。主なもの:
              <Bullets
                items={[
                  <ExternalLink key="threads" href="https://help.instagram.com/769983657850450">Threads 利用規約</ExternalLink>,
                  <ExternalLink key="x" href="https://x.com/ja/tos">X 利用規約</ExternalLink>,
                  <ExternalLink key="xa" href="https://help.x.com/ja/rules-and-policies/x-automation">X の自動化のルール</ExternalLink>,
                  <ExternalLink key="ig" href="https://help.instagram.com/581066165581870">Instagram 利用規約</ExternalLink>,
                  <ExternalLink key="fb" href="https://www.facebook.com/terms">Meta 利用規約（Facebook）</ExternalLink>,
                  <ExternalLink key="fbp" href="https://www.facebook.com/policies_center/pages_groups_events">Facebook ページのポリシー</ExternalLink>,
                  <ExternalLink key="tt" href="https://www.tiktok.com/legal/page/row/terms-of-service/ja-JP">TikTok サービス規約</ExternalLink>,
                  <ExternalLink key="ttm" href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en">TikTok の音楽の利用の確認（Music Usage Confirmation。英語のページだけ）</ExternalLink>,
                  <ExternalLink key="ttb" href="https://www.tiktok.com/legal/page/global/bc-policy/ja-JP">TikTok のブランドコンテンツのポリシー（Branded Content Policy）</ExternalLink>,
                  <ExternalLink key="yt" href="https://www.youtube.com/t/terms">YouTube 利用規約</ExternalLink>,
                  <ExternalLink key="gh" href="https://docs.github.com/ja/site-policy/github-terms/github-terms-of-service">GitHub 利用規約</ExternalLink>,
                ]}
              />
            </>,
            "同じ文面や、ほとんど同じ文面を、複数の X のアカウントに投稿しないでください（X の自動化のルールで禁じられています）。",
            "SNS の側の都合（仕様や料金の変更、障害、審査、アカウントの制限）で、投稿できない・遅れる・機能が使えなくなることがあります。投稿の結果は、投稿の画面の「送信の結果」で確認してください。",
            "Instagram への投稿は、Instagram の仕組み上、本サービスからは取り消せません。取り消すときは、Instagram のアプリから消してください。",
            "TikTok に送るときは、公開範囲・コメントの許可・宣伝の内容の表示を利用者が選び、送る前に TikTok の音楽の利用の確認（宣伝の内容にブランドコンテンツを選んだときはブランドコンテンツのポリシーも）に同意します。選んだ内容と、宣伝であることの表示が正しいことは、利用者が責任を持ちます。TikTok への投稿は、TikTok の仕組み上、本サービスからは取り消せません。取り消すときは、TikTok のアプリから消してください。",
            "YouTube に送るときは、YouTube 利用規約に従ってください。公開範囲・子ども向けかどうか・改変や合成の申告は利用者が選び、その内容に責任を持ちます。本サービスは YouTube API サービスを使って動画を上げ、上げた動画を直したり消したりはしません。取り消すときは、YouTube Studio から消してください。",
            "note と Substack は、公式の投稿の仕組みがないため、本サービスからは投稿しません。利用者が手動で投稿し、記録する形です。",
            "App Store Connect・RevenueCat の鍵を預けるときと、Google Play で本サービスの読み取り用のアカウントを招待するときは、利用者が権限を持つアプリのものだけにしてください。本サービスは数字を読むだけで、ストアや課金の設定を書き換えません。",
          ]}
        />
      </LegalSection>

      <LegalSection id="ai" n={next()} title="AI の案">
        <Clauses
          items={[
            "本サービスは、Anthropic の AI（Claude）を使って、アカウント設計の案、紹介文、投稿のネタと下書き、運用の相談への答え、数字の振り返り（よかった点と次の一手）、目標とロードマップの案を作ります。また、Google の AI（Gemini）を使って、利用者が書いた・選んだ絵の説明から画像を作ります。AI に送る内容は、プライバシーポリシーに書いています。",
            "AI の数字の読み方や次の一手は目安で、フォロワーや成果が増えることを約束するものではありません。",
            "AI の案は、まちがっていたり、事実と違ったり、他の人の権利に触れたりすることがあります。投稿する前に、必ず中身を確認して、自分の言葉として直してください。採用して投稿するかどうかは、利用者が決めます。",
            "自動投稿は、利用者が設定し、自動で送ることに同意したときだけ動きます。AI が作った文（設定したときは、AI がつくった画像と、AI が書いて本サービスが画像に重ねた見出しを含みます）を、送る前の確認（字数・ほかの投稿と似すぎていないか・AI っぽさのチェック）を通して、利用者のアカウントから利用者の投稿として送ります。X・TikTok・YouTube は、その SNS の決まりにより、利用者が中身を見て承認したものだけを送ります。",
            "自動投稿で送信済みの投稿の内容と結果の責任は、利用者にあります。送る前の確認で、すべての誤り・事実と違うこと・他の人の権利に触れることを防げるとは限りません。本サービスは送る予定を前の日に画面と通知で知らせるので、利用者は送る予定と送信済みの投稿を見られるようにし、気になったときは直す・その投稿を送らない・止める・SNS 上で取り消すをしてください。",
            "AI との会話に、他の人の個人情報や、秘密にすべき情報（パスワード、鍵、顧客の情報など）を書かないでください。",
            "AI で作った画像には、AI で作ったことの印（画面の札と、画像の中の情報）を付けます。印を消したり、AI で作ったことを隠して本物の写真のように見せたりしないでください。SNS に投稿するときは、その SNS の決まりに沿って、AI で作ったことの表示を付けてください。AI で作った画像を本サービスから送るとき（自動投稿を含みます）は、SNS が仕組みを用意している範囲で（Threads・Instagram・X）、本サービスが AI で作ったことの印を付けて送ります。",
            "AI で作った画像は、同じような画像がほかの人にも作られることがあり、法律上の権利（著作権）が生じない場合があります。あなただけのものになるとは限りません。何を作るか、作った画像をどう使うかは、利用者の責任です。",
            "AI の案や AI で作った画像を採用して作ったものについて、運営者は権利を主張しません。",
          ]}
        />
      </LegalSection>

      <LegalSection id="content" n={next()} title="利用者が入れた内容">
        <Clauses
          items={[
            "利用者が本サービスに入れた文章や、本サービスで作った投稿の権利は、利用者のものです。",
            "運営者は、本サービスを動かすため（保存、表示、SNS への送信、AI に送ること）にだけ、その内容を使います。宣伝などほかの目的に使うときは、前もって利用者の許可を得ます。",
            "投稿の内容と、投稿したことの結果は、利用者が責任を持ちます。",
            "成果を自動で記録する API のキーは、利用者が自分の責任で管理してください。キーが漏れたおそれがあるときは、すぐに「成果を自動で記録する」の画面で使えなくしてください。API では、顧客の氏名・メールアドレス・会員の ID など、個人を特定できる情報を送らないでください。",
          ]}
        />
      </LegalSection>

      <LegalSection id="prohibited" n={next()} title="してはいけないこと">
        <Bullets
          items={[
            "法律や、公序良俗に反すること",
            "他の人の権利（著作権、商標権、肖像権、プライバシーなど）を侵すこと",
            "スパム（同じ内容の大量の投稿、望まれていない宣伝、無関係な人へのメンション）や、SNS の規約に反する投稿",
            "人をだます内容、差別や嫌がらせ、暴力をあおる内容の投稿",
            "他の人の SNS の投稿を、その人の許可なく、自分のものとして書き写して投稿すること（引用の機能で元の投稿を示すときを除く）",
            "他の人の SNS のアカウントや、他の人のアプリのストア・課金の鍵を、その人の許可なくつなぐこと",
            "本サービスや、つないだ SNS・GitHub に、過剰な負荷をかけたり、不正にアクセスしたりすること",
            "本サービスの月の上限や制限を、すり抜けようとすること",
            "権利を持っていない音楽・映像を含む動画や、写っている人の同意を得ていない動画を、本サービスから SNS に送ること",
            "AI で、実在の人に似せた画像や、実際と違う商品・お店・顧客の様子を本物の写真のように見せる画像を作り、見た人を誤解させる使い方をすること（景品表示法などの法律に反する表示を含む）",
            "AI に、本サービスの使い道と関係のない作業をさせたり、Anthropic の利用規定や Google の生成 AI の禁止事項（Generative AI Prohibited Use Policy）に反する内容を作らせたりすること",
            "その他、運営者が本サービスの運営のために適切でないと判断した行為",
          ]}
        />
      </LegalSection>

      <LegalSection id="suspend" n={next()} title="利用の停止">
        <p>
          利用者が前の条のことをしたとき、またはそのおそれが高いとき、運営者は事前の知らせなしに、投稿の予約を止める、アカウントを使えなくする、などの対応をとることがあります。急ぎでないときは、先に理由を知らせ、直す機会を設けます。
        </p>
        <p>
          運営者は、SNS の規約や決まりが変わったとき、SNS から求めがあったとき、自動投稿が SNS の規約や前の条に反するおそれがあるとき、続けて送れないときは、自動投稿を止めることがあります。止めたときは画面と通知で知らせます。
        </p>
      </LegalSection>

      <LegalSection id="change-stop" n={next()} title="本サービスの変更・休止・終了">
        <Clauses
          items={[
            "運営者は、本サービスの内容を変えたり、点検や障害のために一時的に止めたりすることがあります。",
            "試用の間は、利用者の声をもとに、機能・画面・月の上限などを変えることが多くあります。使えていた機能を外すなど、利用者に不利になる大きな変更は、前もって画面やメールで知らせます。",
            "本サービスを終えるときは、終える日の 30 日前までに知らせます。その間に、利用者は自分の投稿などを確認できます。",
          ]}
        />
      </LegalSection>

      <LegalSection id="withdraw" n={next()} title="退会">
        <p>
          利用者は、「ログインと退会」の画面からいつでも退会できます。退会すると、預かっている情報は
          <InlineLink href="/privacy#retention">
            プライバシーポリシー
          </InlineLink>
          のとおり消えます。SNS に投稿したものは消えないので、消したいときは退会の前に取り消してください。
        </p>
      </LegalSection>

      <LegalSection id="disclaimer" n={next()} title="運営者の責任">
        <Clauses
          items={[
            "運営者は、本サービスが正しく動くよう、また預かった情報を守るよう、注意を払って運営します。ただし、本サービスが利用者の目的（フォロワーや成果が増える、など）に合うこと、いつでも止まらずに動くことまでは約束できません。",
            "本サービスに出る数字は、SNS・ストア・課金の各社の集計の遅れや仕様の違いで、各社の画面の数字と違うことがあります。",
            "SNS の仕様の変更や障害、SNS によるアカウントの制限、AI の案の誤りによって利用者に損害が出たときは、運営者に故意または重大な過失がある場合を除き、運営者は責任を負いません。",
            "運営者が責任を負う場合でも、運営者に故意または重大な過失がある場合を除き、直接かつ通常の損害に限ります。",
            "利用者が消費者契約法の消費者にあたる場合で、この条の定めが同法により無効となるときは、その部分は適用しません。",
          ]}
        />
      </LegalSection>

      <LegalSection id="revise" n={next()} title="規約の変更">
        <p>
          運営者は、法律や本サービスの内容が変わったときなどに、この規約を変えることがあります。変えるときは、変える内容と施行日を、施行日より前に本サービスの画面やメールで知らせます。施行日のあとも本サービスを使い続けた場合は、変更後の規約に同意したものとします。
        </p>
      </LegalSection>

      <LegalSection id="law" n={next()} title="準拠法と裁判所">
        <p>
          この規約は日本の法律に従います。本サービスについて争いが起きたときは、{orPending(LEGAL.court)}を第一審の専属的な合意管轄裁判所とします。
        </p>
      </LegalSection>

      <LegalSection id="contact" n={next()} title="運営者と問い合わせ先">
        <Bullets items={[`運営者: ${operator}`, `問い合わせ先: ${orPending(LEGAL.contact)}`]} />
      </LegalSection>
    </LegalPage>
  );
}

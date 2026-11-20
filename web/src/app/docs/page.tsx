import type { Metadata } from "next";
import { links, TUSD8_ADDRESS } from "@aevum-kit/aevum";
import { GitHubIcon } from "@/components/Icons";
import { repoUrl } from "@/lib/env";
import { LaterSections } from "./LaterSections";
import { Code, HACKATHON_URL, DISCORD_URL } from "./shared";

export const metadata: Metadata = { title: "Docs" };


const sections = [
  { id: "challenge", label: "The challenge" },
  { id: "quickstart", label: "Quickstart" },
  { id: "network", label: "Network details" },
  { id: "tokens", label: "Get test tokens" },
  { id: "deploy", label: "Deploy to Aevum" },
  { id: "checkout", label: "How the checkout works" },
  { id: "differences", label: "Differences from Ethereum" },
  { id: "commands", label: "Commands" },
  { id: "submitting", label: "Submitting your project" },
  { id: "judging", label: "Judging" },
  { id: "faq", label: "FAQ" },
];

export default function DocsPage() {
  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">Docs</p>
          <h1>Build on Aevum testnet</h1>
          <p className="lede">
            Everything in this kit, on one page: run it locally, deploy to chain 44005, and the few places where Aevum behaves differently
            from Ethereum.
          </p>
        </div>
        <a className="btn secondary" href={repoUrl} target="_blank" rel="noreferrer">
          <GitHubIcon />
          View the code on GitHub
        </a>
      </div>

      <div className="notice warn">
        <strong>Judging counts activity on Aevum.</strong>
        <span>Contracts, payments and transfers must happen on Aevum testnet. Settling only on another chain (for example x402 on Base) doesn&apos;t count.</span>
      </div>

      <div className="docs">
        <nav className="docs-toc" aria-label="On this page">
          <p className="docs-toc-title">On this page</p>
          {sections.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.label}
            </a>
          ))}
        </nav>

        <article className="docs-body">
          <section id="challenge">
            <h2>Aevum Builder Challenge #1</h2>
            <p>
              Build a payment app with the <strong>tUSD8</strong> stablecoin on Aevum testnet. Fully online, solo or teams of 2 to 4. Your
              project is built during the build window, and every contract runs on Aevum testnet with test tokens only. Open-source
              boilerplate, templates and this kit are allowed when their license permits it. See{" "}
              <a href="#licenses">Licenses and credit</a>.
            </p>
            <div className="table-wrap">
              <table className="data docs-table">
                <tbody>
                  <tr><th scope="row">Kickoff</th><td>16 Nov 2026, 14:00 HKT (06:00 UTC)</td></tr>
                  <tr><th scope="row">Submission deadline</th><td>11 Dec 2026, 16:00 HKT (08:00 UTC). Late submissions aren&apos;t accepted.</td></tr>
                  <tr><th scope="row">Judging</th><td>12 to 14 Dec 2026</td></tr>
                  <tr><th scope="row">Winners</th><td>15 Dec 2026, 14:00 HKT (06:00 UTC)</td></tr>
                  <tr><th scope="row">Prizes</th><td>$1,500 in USDT: 1st $800, 2nd $500, 3rd $200</td></tr>
                  <tr><th scope="row">Help</th><td><a href={DISCORD_URL} target="_blank" rel="noreferrer">QDay Discord</a>, Monday to Friday, 10:00 to 18:00 HKT</td></tr>
                  <tr><th scope="row">Submit at</th><td><a href={HACKATHON_URL} target="_blank" rel="noreferrer">dorahacks.io/hackathon/qday</a></td></tr>
                </tbody>
              </table>
            </div>
            <h3>Tracks</h3>
            <div className="table-wrap">
              <table className="data docs-table wide">
                <thead>
                  <tr><th>Track</th><th>Where this kit helps</th></tr>
                </thead>
                <tbody>
                  <tr><td><strong>Invoice Payments</strong></td><td>An order id is an invoice id. <code>Checkout.paymentOf(orderId)</code> tells you if it&apos;s paid; the <code>Paid</code> event is the receipt.</td></tr>
                  <tr><td><strong>Payroll and Vesting</strong></td><td>Reuse the tUSD8 setup, the chunked event reader and the relayer. Streaming and schedules are yours to build.</td></tr>
                  <tr><td><strong>Crowdfunding</strong></td><td>Pledges are payments to a campaign contract. Start from <code>Checkout.sol</code> and add goals, deadlines and refunds.</td></tr>
                  <tr><td><strong>Confirmation of Payee</strong></td><td>Check who you&apos;re paying before you sign. QDay&apos;s ERC-8004 registry is still in internal testing and isn&apos;t open for this challenge, so keep the name-to-address mapping in your own contract.</td></tr>
                  <tr><td><strong>Decentralized Payments</strong></td><td>Gasless checkout (EIP-3009 + relayer) works today. Account abstraction is on its way to this kit.</td></tr>
                  <tr><td><strong>Digital Ownership</strong></td><td>Pay in tUSD8, then mint or transfer the asset in the same contract call.</td></tr>
                  <tr><td><strong>Native AI Assistants</strong></td><td><code>examples/pay-gasless</code> shows a script that signs and pays without a browser, the starting point for an agent.</td></tr>
                  <tr><td><strong>Other business payment tools</strong></td><td>Anything that moves tUSD8 on Aevum for a real business need.</td></tr>
                </tbody>
              </table>
            </div>
            <p>
              Full rules: <a href={HACKATHON_URL} target="_blank" rel="noreferrer">the DoraHacks challenge page</a>. They win over anything on
              this page.
            </p>
          </section>

          <section id="quickstart">
            <h2>Quickstart</h2>
            <p>
              Five minutes, no funds needed. You need Node 22+, pnpm and Foundry (<code>foundryup</code>).
            </p>
            <Code>{`
git clone --recursive ${repoUrl}.git
cd aevum-starter-kit
make install          # Solidity libs + JS packages
make check            # build, Shanghai opcode check, unit tests, fork tests
`}</Code>
            <p>Run the whole app against a local copy of Aevum, with the real tUSD8 and free test balances:</p>
            <Code>{`
# terminal 1: local copy of Aevum testnet on 127.0.0.1:8555 (chain 440050)
make fork

# terminal 2: deploy Checkout and give yourself test money
make deploy-fork                      # prints the Checkout address
make deal TO=<your wallet address>    # 100 tUSD8 + 10 tQDAY, on the fork only

cp web/.env.example web/.env.local
#   NEXT_PUBLIC_NETWORKS=fork,aevum
#   NEXT_PUBLIC_CHECKOUT_FORK=<address from deploy-fork>
#   RELAYER_PRIVATE_KEY=<an anvil test key>   (optional: enables gasless mode)
make dev
`}</Code>
            <p>
              Use the <strong>Local fork / Aevum testnet</strong> switcher in the header. The first time you pick the fork, your wallet offers to
              add &quot;Aevum fork (local)&quot; as a new network. After that, switching is one click, and your real testnet network stays
              untouched.
            </p>
            <div className="card info">
              <h3>Why the fork has its own chain ID (440050)</h3>
              <p className="sub">
                It copies Aevum&apos;s state (accounts, balances, tUSD8), but anything you sign there, such as an EIP-3009 authorization or a
                permit, can&apos;t be replayed on the real testnet, and wallets never mix the two up. <code>make deploy-fork</code> also deploys
                from a random address nobody has the key to, so its contract addresses can&apos;t be claimed on the real testnet.
              </p>
            </div>
            <p>
              Any of anvil&apos;s default accounts works as a local relayer. Those keys are public, so the relayer refuses them on Aevum testnet: give it a fresh test wallet there. Want an empty
              chain instead? <code>make anvil</code> + <code>make deploy-local</code> deploys a <code>MockUSD8</code> that anyone can mint with{" "}
              <code>make mint</code>.
            </p>
          </section>

          <section id="network">
            <h2>Network details</h2>
            <div className="table-wrap">
              <table className="data docs-table">
                <tbody>
                  <tr><th scope="row">Network</th><td>QDay Aevum Testnet</td></tr>
                  <tr><th scope="row">Chain ID</th><td><code>44005</code></td></tr>
                  <tr><th scope="row">RPC</th><td><code>https://rpc-test.qday.info</code> (HTTPS only, no WebSocket)</td></tr>
                  <tr><th scope="row">Explorer</th><td><a href={links.explorer} target="_blank" rel="noreferrer">{links.explorer.replace("https://", "")}</a></td></tr>
                  <tr><th scope="row">Gas token</th><td>tQDAY (18 decimals), about 1 gwei. 1 tQDAY covers hundreds of contract calls.</td></tr>
                  <tr><th scope="row">EVM version</th><td><strong>Shanghai</strong></td></tr>
                  <tr><th scope="row">tUSD8</th><td><code className="wrap">{TUSD8_ADDRESS}</code><br />6 decimals, USDC-style: EIP-2612 <code>permit</code>, EIP-3009 signed transfers. EIP-712 domain <code>name: &quot;tUSD8&quot;</code>, <code>version: &quot;2&quot;</code>.</td></tr>
                  <tr><th scope="row">Multicall3</th><td><code className="wrap">0xcA11bde05977b3631167028862bE2a173976CA11</code></td></tr>
                </tbody>
              </table>
            </div>
            <p>
              All of this is exported from <code>@aevum-kit/aevum</code> (<code>packages/aevum/src/chain.ts</code> and <code>contracts.ts</code>).
            </p>
          </section>

          <section id="tokens">
            <h2>Get test tokens</h2>
            <ul>
              <li>
                <strong>Discord faucet (for challenge participants, recommended):</strong> enough to deploy and pay, and no mainnet balance
                needed. See below.
              </li>
              <li>
                <strong>Web faucet:</strong>{" "}
                <a href={links.faucetWeb} target="_blank" rel="noreferrer">faucet.qday.info</a>. Check the page for its rules.
              </li>
              <li>
                <strong>Local fork:</strong> <code>make deal TO=&lt;address&gt;</code> for unlimited test balances. Nothing leaves your machine.
              </li>
            </ul>
            <p>1 tQDAY is plenty: deploying <code>Checkout</code> costs well under 0.01 tQDAY.</p>
            <h3>Discord faucet</h3>
            <ol>
              <li>
                Join the <a href={DISCORD_URL} target="_blank" rel="noreferrer">QDay Discord</a>.
              </li>
              <li>
                In <code>#verify</code>, react with ✅ to get the <strong>Verified</strong> role.
              </li>
              <li>
                Type <code>/faucet</code>, paste your wallet address, and send. The bot answers privately (only you see it) with the
                transaction links.
              </li>
            </ol>
            <ul>
              <li>You get <strong>1 tQDAY + 5 tUSD8</strong>, usually within a few seconds.</li>
              <li>
                <strong>Once per Discord account and once per address.</strong> Use the address you&apos;ll build with. Running out? Ask in
                the help channel.
              </li>
              <li>It works for Discord accounts that aren&apos;t brand new. If you can&apos;t claim, the bot says why.</li>
              <li>Unlike the web faucet, it doesn&apos;t check for an Ethereum mainnet balance, so a fresh testnet-only wallet works.</li>
            </ul>
          </section>

          <section id="deploy">
            <h2>Deploy to Aevum testnet</h2>
            <p>Keep your deployer key out of files and shell history. Foundry&apos;s encrypted keystore asks for the key once and a password each time:</p>
            <Code>{`
cast wallet import aevum-deployer --interactive   # paste the key of a TEST wallet
cast wallet address --account aevum-deployer      # fund this address from the faucet

make deploy-aevum ACCOUNT=aevum-deployer          # MERCHANT defaults to the deployer
MERCHANT=0x... make deploy-aevum ACCOUNT=aevum-deployer
`}</Code>
            <p>
              Then set <code>NEXT_PUBLIC_CHECKOUT_AEVUM</code> in <code>web/.env.local</code> and add <code>aevum</code> to{" "}
              <code>NEXT_PUBLIC_NETWORKS</code>.
            </p>
            <p>
              <strong>Putting the app online:</strong> set <code>NEXT_PUBLIC_NETWORKS=aevum</code> only. With <code>fork</code> or{" "}
              <code>local</code> listed, visitors get a &quot;Local fork&quot; option that points at their own 127.0.0.1. Give the relayer its own
              wallet with a little tQDAY, and read the relayer notes in <a href="#checkout">How the checkout works</a>.
            </p>
            <div className="notice bad">
              <strong>Use a wallet made only for testing.</strong>
              <span>Never paste a private key into chat, an issue, or a committed file.</span>
            </div>
            <p>
              <strong>Contract verification</strong> on the explorer isn&apos;t working yet, so <code>forge verify-contract</code> fails for now.
              Put your contract addresses and a link to the exact commit in your README and submission instead.
            </p>
          </section>

          <section id="checkout">
            <h2>How the checkout works</h2>
            <p>
              <code>Checkout</code> takes one token and one merchant address. Each <code>orderId</code> (any <code>bytes32</code>) can be paid
              once. The money goes straight to the merchant, and the <code>Paid(orderId, payer, amount)</code> event is the receipt.
            </p>
            <div className="grid-2">
              <div className="card">
                <h3>Standard</h3>
                <p className="sub">Two transactions. The buyer pays gas.</p>
                <Code>{`
buyer → approve(Checkout, amount) → tUSD8
buyer → pay(orderId, amount)      → Checkout
        Checkout → transferFrom   → merchant
`}</Code>
              </div>
              <div className="card">
                <h3>Gasless</h3>
                <p className="sub">One signature. The buyer needs no tQDAY.</p>
                <Code>{`
buyer   signs ReceiveWithAuthorization (off-chain)
relayer → payWithAuthorization(...) → Checkout
          Checkout → receiveWithAuthorization
          tUSD8 → Checkout → merchant
`}</Code>
              </div>
            </div>
            <p>Design choices worth keeping:</p>
            <ul>
              <li>
                The signed <code>nonce</code> must equal <code>Checkout.authorizationNonce(orderId)</code>. That binds the signature to one order, so
                a relayer can&apos;t reuse it to mark a different order as paid.
              </li>
              <li>
                <code>receiveWithAuthorization</code> (not <code>transferWithAuthorization</code>) means only the Checkout can pull the funds, so
                nobody can front-run the signature into a plain transfer.
              </li>
              <li>
                The contract doesn&apos;t know prices. Your app decides what an order costs (<code>priceOf</code> in{" "}
                <code>web/src/lib/order.ts</code>) and checks <code>paymentOf(orderId)</code> <strong>and its amount</strong> before delivering.
              </li>
            </ul>
            <p>
              The relayer (<code>web/src/app/api/relay/route.ts</code>) pays gas for anyone who calls it, so it has rails. Keep them:
            </p>
            <ul>
              <li>Only <code>payWithAuthorization</code> on your Checkout, nothing else.</li>
              <li>Only the price your app set for that order. Otherwise anyone could burn your gas with 0.000001 tUSD8 payments.</li>
              <li>Skips orders already paid or already being submitted, and simulates before sending.</li>
              <li>Refuses anvil&apos;s public keys on a real network, caps the signature window at 1 hour, rate-limits per IP and per payer, and stops at a daily cap.</li>
              <li>
                <strong>The limits live in memory.</strong> Fine for <code>next start</code> on one server; on serverless hosts move them to a shared
                store (Redis, your database). Set <code>TRUSTED_IP_HEADER</code> to your host&apos;s client-IP header.
              </li>
            </ul>
            <div className="notice warn">
              <strong>Anyone can pay any order, with any amount.</strong>
              <span>
                <code>pay(orderId, 1)</code> marks an order as paid for 0.000001 tUSD8 and can front-run the real buyer. Never ship on{" "}
                <code>isPaid</code> alone: compare the amount. For production, key payments by <code>keccak256(payer, orderId)</code> or have the
                merchant sign each quote, and use unguessable order ids.
              </span>
            </div>
            <p>Code to read, in order:</p>
            <ol>
              <li><code>contracts/src/Checkout.sol</code></li>
              <li><code>contracts/test/Checkout.t.sol</code>: every rule above as a test</li>
              <li><code>contracts/test/fork/AevumFork.t.sol</code>: the same flows against the real tUSD8</li>
              <li><code>examples/src/pay-gasless.ts</code>: sign and relay in about 40 lines</li>
              <li><code>web/src/app/checkout/page.tsx</code>: both modes in the UI</li>
            </ol>
          </section>

          <LaterSections />

          <p className="fine">
            Source and full README: <a href={repoUrl} target="_blank" rel="noreferrer">{repoUrl.replace("https://", "")}</a>. QDay&apos;s general
            guide: <a href={links.docs} target="_blank" rel="noreferrer">{links.docs.replace("https://", "")}</a>. MIT licensed, © 2026 PQA
            Labs.
          </p>
        </article>
      </div>
    </main>
  );
}

import { links } from "@aevum-kit/aevum";
import { repoUrl } from "@/lib/env";
import { Code, DISCORD_URL } from "./shared";

/** Docs sections from "Differences from Ethereum" to the FAQ (split from page.tsx to keep files short). */
export function LaterSections() {
  return (
    <>
    <section id="differences">
      <h2>Differences from Ethereum</h2>
      <div className="table-wrap">
        <table className="data docs-table wide">
          <thead>
            <tr><th>Topic</th><th>What happens</th><th>What to do</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Shanghai EVM</strong></td>
              <td>Cancun opcodes (<code>MCOPY</code>, <code>TSTORE</code>/<code>TLOAD</code>, blob ops) don&apos;t exist. Cancun bytecode deploys, then reverts with <code>invalid opcode</code>.</td>
              <td>Keep <code>evm_version = &quot;shanghai&quot;</code>. <code>make build</code> runs <code>tools/check-shanghai.mjs</code>. Avoid OpenZeppelin&apos;s <code>*Transient</code> contracts.</td>
            </tr>
            <tr>
              <td><strong>anvil hides it</strong></td>
              <td>Plain <code>anvil --fork-url</code> runs Cancun, so bad bytecode passes local tests.</td>
              <td>Always add <code>--hardfork shanghai</code> (the Makefile does).</td>
            </tr>
            <tr>
              <td><strong>1,000-block log limit</strong></td>
              <td><code>eth_getLogs</code> over more than 1,000 blocks fails.</td>
              <td>Use <code>getLogsChunked</code> from <code>@aevum-kit/aevum</code>, starting from your deploy block.</td>
            </tr>
            <tr>
              <td><strong>No WebSocket RPC</strong></td>
              <td><code>watchContractEvent</code> over WS won&apos;t connect.</td>
              <td>Poll over HTTPS (viem&apos;s default for <code>http()</code>).</td>
            </tr>
            <tr>
              <td><strong>Explorer verification</strong></td>
              <td>Not working yet.</td>
              <td>Share addresses and the exact commit instead.</td>
            </tr>
            <tr>
              <td><strong>Legacy transactions</strong></td>
              <td>The kit&apos;s scripts and relayer send legacy (type 0) transactions, like QDay&apos;s own faucet.</td>
              <td><code>--legacy</code> in <code>forge script</code>, <code>type: &quot;legacy&quot;</code> in viem.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section id="commands">
      <h2>Commands</h2>
      <Code>{`
make install        Fetch Solidity libs and JS packages
make build          Compile contracts and check they are Shanghai-safe
make test           Unit tests (local, no network)
make test-fork      Tests against the real tUSD8 on a local fork of Aevum
make check          Everything CI runs
make anvil          Empty local chain (31337) with Aevum's EVM rules
make fork           Local copy of Aevum testnet on 127.0.0.1:8555 (chain 440050)
make deploy-local   Deploy MockUSD8 + Checkout to \`make anvil\`
make deploy-fork    Deploy Checkout (real tUSD8) to \`make fork\`
make deploy-aevum   Deploy Checkout to Aevum testnet (ACCOUNT=<keystore>)
make mint           \`make anvil\` only: mint MockUSD8 (TO=, CHECKOUT=, AMOUNT=)
make deal           \`make fork\` only: give TO tUSD8 and tQDAY
make dev            Start the web app
`}</Code>
      <p>
        Examples (copy <code>examples/.env.example</code> to <code>examples/.env</code> first):
      </p>
      <Code>{`
pnpm example check-setup      # chain, block, gas price and balances of ADDRESS
pnpm example pay-gasless      # BUYER_KEY signs, RELAYER_KEY submits
pnpm example read-payments    # every Paid event, 1,000 blocks at a time
`}</Code>
    </section>

    <section id="submitting">
      <h2>Submitting your project</h2>
      <p>What the challenge asks for:</p>
      <ul>
        <li><strong>Open-source code:</strong> a public GitHub repository with clean, readable code.</li>
        <li><strong>Aevum integration:</strong> evidence that your app runs on QDay infrastructure, for example your contracts or QDay dapps.</li>
        <li><strong>Live deployment:</strong> a working demo, a prototype interface, or a Docker image that runs the app.</li>
        <li><strong>Documentation:</strong> the problem you solve, your architecture, the core workflows, and the technologies you used.</li>
        <li><strong>Demo:</strong> the top 5 projects present a 3 to 5 minute live walkthrough on a video call.</li>
      </ul>
      <p>Make it easy for judges to check your on-chain activity:</p>
      <ul>
        <li>Contract addresses on Aevum testnet (<code>44005</code>), with explorer links.</li>
        <li>A link to the exact commit you deployed.</li>
        <li>A few transaction hashes that show your app working. The receipt and activity pages show them.</li>
      </ul>
      <h3>Before you submit</h3>
      <ul className="checklist">
        <li>Submitted before the deadline. Submit early; the portal gets slow at the end.</li>
        <li>The repo is public and opens in a logged-out browser.</li>
        <li>No private keys, <code>.env</code> files or API keys in the repo or its commit history.</li>
        <li>A stranger can run the project from your README.</li>
        <li>Contracts and payments are on Aevum testnet, not another network.</li>
        <li>The demo link works without logging in.</li>
        <li>Every team member is listed and registered.</li>
        <li>The repo has an open-source license, and every template or snippet you reused is credited.</li>
      </ul>
      <h3 id="licenses">Licenses and credit</h3>
      <p>
        The organizers confirmed that boilerplate, scaffolding and templates are allowed, as long as their license permits the use.
        This kit is MIT licensed, so you can build on it.
      </p>
      <ul>
        <li>Put a permissive open-source license on your repo, usually MIT or Apache 2.0.</li>
        <li>
          If you start from this kit, keep its <code>LICENSE</code> file (or its copyright notice) and say so in your README, for example:
          &quot;Based on Aevum Starter Kit (MIT, PQA Labs)&quot;.
        </li>
        <li>Keep the original copyright and license headers in any file you copy from another project.</li>
        <li>Put a short comment above any code snippet you borrow, naming the source repo, author and license.</li>
        <li>
          List your third-party dependencies and their licenses in your README or a <code>NOTICE</code> file. This kit&apos;s{" "}
          <a href={`${repoUrl}/blob/main/NOTICE.md`} target="_blank" rel="noreferrer">NOTICE.md</a> shows one way to do it.
        </li>
        <li>If you copy a whole directory or library, keep its original <code>LICENSE</code> file in that folder.</li>
      </ul>
    </section>

    <section id="judging">
      <h2>Judging</h2>
      <p>What judges look at. The DoraHacks page has the current list and weights.</p>
      <div className="table-wrap">
        <table className="data docs-table wide">
          <thead>
            <tr><th>Criterion</th><th>What it means</th></tr>
          </thead>
          <tbody>
            <tr><td><strong>Innovation</strong></td><td>A new idea, architecture or business model that goes beyond templates (this kit included). Creative use of agents and agentic payments.</td></tr>
            <tr><td><strong>Technical quality</strong></td><td>Deep, correct platform use (smart accounts, scoped sessions, budgets, expiry). Tested code that handles retries, idempotency and async failures.</td></tr>
            <tr><td><strong>Real-world utility</strong></td><td>A real problem for a clear audience that would pay. A believable path to merchants, agents and mainnet.</td></tr>
            <tr><td><strong>User experience</strong></td><td>Fast onboarding, clear status and error messages, works across devices. A pitch that explains the problem.</td></tr>
            <tr><td><strong>Demo</strong></td><td>A reliable testnet demo with live on-chain activity, showing the main flow and how failures are handled.</td></tr>
            <tr><td><strong>Documentation</strong></td><td>Setup steps, an architecture diagram, API references, integrations, assumptions, limitations and a roadmap.</td></tr>
            <tr><td><strong>Safety and controls</strong></td><td>Least-privilege sessions, budget caps, safe key storage, injection protection, audit trails, verifiable receipts, easy revoke.</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section id="faq">
      <h2>FAQ</h2>
      <dl className="faq">
        <dt>Do I have to use Checkout?</dt>
        <dd>No. It&apos;s an example. Keep the parts you need (<code>packages/aevum</code>, the chunked log reader, the setup checker) and replace the rest.</dd>
        <dt>Can I use account abstraction?</dt>
        <dd>It isn&apos;t required for this challenge, and there&apos;s no officially supported bundler or paymaster. A normal wallet plus tUSD8 payments is enough. To spare users gas, use the gasless checkout in this kit (EIP-3009 with a relayer). For budgets, limits, expiry and revoke, write them into your own contract. You can deploy your own ERC-4337 setup if you want to, but the team won&apos;t support or debug it.</dd>
        <dt>Can I use Hardhat?</dt>
        <dd>Yes. Set <code>evmVersion: &quot;shanghai&quot;</code> in the Solidity settings, and <code>hardfork: &quot;shanghai&quot;</code> for the Hardhat network.</dd>
        <dt>My transaction fails with invalid opcode.</dt>
        <dd>You compiled for Cancun. See <a href="#differences">Differences from Ethereum</a>.</dd>
        <dt>eth_getLogs errors on a big range.</dt>
        <dd>Split it into 1,000-block chunks with <code>getLogsChunked</code>.</dd>
        <dt>Can I deploy to Sepolia or another testnet?</dt>
        <dd>Not for the challenge. Contracts and payments must be on Aevum testnet (<code>44005</code>).</dd>
        <dt>Can I pay gas in tUSD8?</dt>
        <dd>Not out of the box: there&apos;s no public paymaster that takes tUSD8 yet. Gasless checkout (a relayer pays the tQDAY) is the way to spare users gas today.</dd>
        <dt>Which explorer?</dt>
        <dd><a href={links.explorer} target="_blank" rel="noreferrer">{links.explorer.replace("https://", "")}</a>. explorer.qday.io is mainnet.</dd>
        <dt>Where do I ask for help?</dt>
        <dd>
          In the <a href={DISCORD_URL} target="_blank" rel="noreferrer">QDay Discord</a>&apos;s Builder Challenge channels (verify first
          to see them). The team answers Monday to Friday, 10:00 to 18:00 HKT (02:00 to 10:00 UTC).
        </dd>
        <dt>The web faucet says &quot;address not eligible&quot;.</dt>
        <dd>The web faucet only pays addresses that hold a little ETH, USDT or USDC on Ethereum mainnet. Use the Discord faucet instead.</dd>
      </dl>
    </section>
    </>
  );
}

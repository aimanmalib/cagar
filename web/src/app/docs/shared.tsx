export const HACKATHON_URL = "https://dorahacks.io/hackathon/qday/detail";
export const DISCORD_URL = "https://discord.gg/bYPhjmrSfK";

export function Code({ children }: { children: string }) {
  return (
    <pre className="code">
      <code>{children.trim()}</code>
    </pre>
  );
}

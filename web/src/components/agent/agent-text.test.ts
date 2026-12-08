import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentText, agentTextParts } from "./agent-text";

const html = (text: string) => renderToStaticMarkup(createElement(AgentText, { text }));

describe("AgentText", () => {
  it("renders the model's **bold** as <strong>, with no asterisks left (the revoke run's own words)", () => {
    const out = html("The contract refused the hold with **MandateRevoked**: the owner revoked this mandate.");
    expect(out).toBe("The contract refused the hold with <strong>MandateRevoked</strong>: the owner revoked this mandate.");
    expect(out).not.toContain("*");
  });

  it("drops a ** with no partner and keeps single asterisks", () => {
    expect(html("Hold placed **for 1.00 tUSD8")).toBe("Hold placed for 1.00 tUSD8");
    expect(html("2 * 3 rooms")).toBe("2 * 3 rooms");
  });

  it("escapes the text: model words never become HTML", () => {
    expect(html("**<img src=x onerror=alert(1)>**")).toBe("<strong>&lt;img src=x onerror=alert(1)&gt;</strong>");
  });

  it("keeps plain text as one part", () => {
    expect(agentTextParts("Nothing to book.")).toEqual([{ text: "Nothing to book.", bold: false }]);
    expect(agentTextParts("**a** and **b**").filter((p) => p.bold).map((p) => p.text)).toEqual(["a", "b"]);
  });
});

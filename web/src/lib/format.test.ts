import { describe, expect, it } from "vitest";
import { addAmounts, share, short, subAmounts } from "./format";

describe("amount helpers", () => {
  it("adds and subtracts decimal strings exactly", () => {
    expect(addAmounts(["0.15", "0.20"], 6)).toBe("0.35");
    expect(addAmounts(["0.1", "0.2"], 6)).toBe("0.30");
    expect(subAmounts("1.00", "0.35", 6)).toBe("0.65");
    expect(subAmounts("0.10", "0.35", 6)).toBe("0.00");
    expect(addAmounts(["0.000001", "1"], 6)).toBe("1.000001");
  });

  it("gives the share of a part in a whole", () => {
    expect(share("0.15", "1.00", 6)).toBe(0.15);
    expect(share("1", "0", 6)).toBe(0);
  });

  it("shortens long hex only", () => {
    expect(short("0x1234567890abcdef1234")).toBe("0x1234…1234");
    expect(short("0x1234")).toBe("0x1234");
  });
});

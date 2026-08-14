import { describe, it, expect } from "@jest/globals";
import { formatTokenCount } from "../../lib/utils";

describe("formatTokenCount", () => {
  describe("values below 1000", () => {
    it("returns raw number for zero", () => {
      expect(formatTokenCount(0)).toBe("0");
    });

    it("returns raw number for small values", () => {
      expect(formatTokenCount(1)).toBe("1");
      expect(formatTokenCount(50)).toBe("50");
      expect(formatTokenCount(999)).toBe("999");
    });
  });

  describe("values in thousands (K)", () => {
    it("formats 1000 as 1.0K", () => {
      expect(formatTokenCount(1000)).toBe("1.0K");
    });

    it("formats values with decimal precision", () => {
      expect(formatTokenCount(1500)).toBe("1.5K");
      expect(formatTokenCount(2500)).toBe("2.5K");
      expect(formatTokenCount(10000)).toBe("10.0K");
    });

    it("rounds to one decimal place", () => {
      expect(formatTokenCount(1234)).toBe("1.2K");
      expect(formatTokenCount(1256)).toBe("1.3K");
      expect(formatTokenCount(999999)).toBe("1000.0K");
    });
  });

  describe("values in millions (M)", () => {
    it("formats 1000000 as 1.0M", () => {
      expect(formatTokenCount(1000000)).toBe("1.0M");
    });

    it("formats values with decimal precision", () => {
      expect(formatTokenCount(1500000)).toBe("1.5M");
      expect(formatTokenCount(2500000)).toBe("2.5M");
      expect(formatTokenCount(10000000)).toBe("10.0M");
    });

    it("rounds to one decimal place", () => {
      expect(formatTokenCount(1234567)).toBe("1.2M");
      expect(formatTokenCount(1256789)).toBe("1.3M");
    });
  });

  describe("edge cases", () => {
    it("handles boundary at exactly 1000", () => {
      expect(formatTokenCount(999)).toBe("999");
      expect(formatTokenCount(1000)).toBe("1.0K");
    });

    it("handles boundary at exactly 1000000", () => {
      expect(formatTokenCount(999999)).toBe("1000.0K");
      expect(formatTokenCount(1000000)).toBe("1.0M");
    });
  });
});

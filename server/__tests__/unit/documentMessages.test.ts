import { buildDocumentGenerationPrompt } from "@shared/documentMessages";
import { DOCUMENT_TYPES, getDocumentTitle, isValidDocumentType, getDocumentTypeInfo } from "@shared/documentTypes";

describe("buildDocumentGenerationPrompt", () => {
  describe("action selection based on isAmending flag", () => {
    it("uses 'Generate' action for new documents", () => {
      const result = buildDocumentGenerationPrompt("business-plan", false, "Business Plan");
      expect(result).toMatch(/^Generate\b/);
      expect(result).not.toMatch(/^Amend\b/);
    });

    it("uses 'Amend' action for existing documents", () => {
      const result = buildDocumentGenerationPrompt("market-research", true, "Market Research");
      expect(result).toMatch(/^Amend\b/);
      expect(result).not.toMatch(/^Generate\b/);
    });
  });

  describe("title inclusion", () => {
    it("includes the provided title in the prompt", () => {
      const title = "Business Plan";
      const result = buildDocumentGenerationPrompt("business-plan", false, title);
      expect(result).toContain(title);
    });

    it("uses the provided title regardless of document type", () => {
      const customTitle = "My Custom Document Title";
      const result = buildDocumentGenerationPrompt("unknown-type", false, customTitle);
      expect(result).toContain(customTitle);
    });

    it("handles titles with special characters", () => {
      const title = "ICP (Ideal Customer Profile)";
      const result = buildDocumentGenerationPrompt("icp", true, title);
      expect(result).toContain(title);
    });
  });

  describe("prompt structure", () => {
    it("mentions 'document' in the prompt", () => {
      const result = buildDocumentGenerationPrompt("pitch-deck", false, "Pitch Deck");
      expect(result.toLowerCase()).toContain("document");
    });

    it("references the conversation context", () => {
      const result = buildDocumentGenerationPrompt("prd", false, "PRD");
      expect(result.toLowerCase()).toContain("conversation");
    });

    it("returns a non-empty string", () => {
      const result = buildDocumentGenerationPrompt("any-type", false, "Any Title");
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe("consistency across all document types from shared config", () => {
    it.each(DOCUMENT_TYPES)(
      "generates valid prompt for $type (new)",
      ({ type, title }) => {
        const result = buildDocumentGenerationPrompt(type, false, title);
        expect(result).toMatch(/^Generate\b/);
        expect(result).toContain(title);
      }
    );

    it.each(DOCUMENT_TYPES)(
      "generates valid prompt for $type (amending)",
      ({ type, title }) => {
        const result = buildDocumentGenerationPrompt(type, true, title);
        expect(result).toMatch(/^Amend\b/);
        expect(result).toContain(title);
      }
    );
  });
});

describe("DOCUMENT_TYPES configuration", () => {
  it("contains exactly 15 document types", () => {
    expect(DOCUMENT_TYPES).toHaveLength(15);
  });

  it("includes roadmap document type", () => {
    expect(DOCUMENT_TYPES.some(d => d.type === "roadmap")).toBe(true);
  });

  it("does not include one-liner document type", () => {
    expect(DOCUMENT_TYPES.some(d => d.type === "one-liner")).toBe(false);
  });

  it("each document type has required fields", () => {
    DOCUMENT_TYPES.forEach(docType => {
      expect(docType.type).toBeDefined();
      expect(docType.title).toBeDefined();
      expect(docType.description).toBeDefined();
      expect(docType.type.length).toBeGreaterThan(0);
      expect(docType.title.length).toBeGreaterThan(0);
      expect(docType.description.length).toBeGreaterThan(0);
    });
  });
});

describe("getDocumentTitle", () => {
  it("returns correct title for known document types", () => {
    expect(getDocumentTitle("business-plan")).toBe("Business Plan");
    expect(getDocumentTitle("roadmap")).toBe("Roadmap");
    expect(getDocumentTitle("icp")).toBe("ICP (Ideal Customer Profile)");
  });

  it("returns title-cased fallback for unknown types", () => {
    expect(getDocumentTitle("unknown-type")).toBe("Unknown Type");
    expect(getDocumentTitle("my-custom-doc")).toBe("My Custom Doc");
  });
});

describe("isValidDocumentType", () => {
  it("returns true for valid document types", () => {
    expect(isValidDocumentType("business-plan")).toBe(true);
    expect(isValidDocumentType("roadmap")).toBe(true);
  });

  it("returns false for invalid document types", () => {
    expect(isValidDocumentType("one-liner")).toBe(false);
    expect(isValidDocumentType("unknown")).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isValidDocumentType("")).toBe(false);
  });

  it("returns false for null/undefined coerced to string", () => {
    expect(isValidDocumentType(String(null))).toBe(false);
    expect(isValidDocumentType(String(undefined))).toBe(false);
  });
});

describe("getDocumentTypeInfo", () => {
  it("returns full info for known document types", () => {
    const info = getDocumentTypeInfo("business-plan");
    expect(info).toBeDefined();
    expect(info?.type).toBe("business-plan");
    expect(info?.title).toBe("Business Plan");
    expect(info?.description).toBeDefined();
  });

  it("returns undefined for unknown document types", () => {
    expect(getDocumentTypeInfo("unknown-type")).toBeUndefined();
    expect(getDocumentTypeInfo("one-liner")).toBeUndefined();
  });

  it("all DOCUMENT_TYPES can be retrieved via getDocumentTypeInfo", () => {
    DOCUMENT_TYPES.forEach(docType => {
      const retrieved = getDocumentTypeInfo(docType.type);
      expect(retrieved).toEqual(docType);
    });
  });
});

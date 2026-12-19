import { describe, expect, it } from "vite-plus/test";
import { check, compile } from "../../src";

const runModel = async (source: string, fileName: string) => {
  const compiled = await compile({ source, fileName });
  const result = await check({
    source: compiled.source,
    config: compiled.config,
    loadModule: compiled.loadModule,
    preparedModules: compiled.preparedModules,
    workers: 1,
  });
  return { compiled, result };
};

describe("native lowering coverage and parity", () => {
  it("keeps lowering enabled when async keywords appear only in comments or strings", async () => {
    const source = `
      // Splits async Promise.then and setTimeout work into sync steps.
      const label = "async Promise then setTimeout";
      let count = 0;

      export const step = () => {
        if (count >= 2) return;
        count += 1;
      };

      export const ok = () => count <= 2 && label.length > 0;
    `;
    const { compiled, result } = await runModel(source, "comment-async.ts");
    const programCode = compiled.loadModule("ProgramCode") ?? "";
    expect(programCode).toContain("VARIABLE model");
    expect(programCode).toContain("NativeStep");
    expect(programCode).toContain("NativeCheck");
    expect(result.status).toBe("success");
    expect(result.distinctStates).toBe(3);
  });

  it("lowers Object.keys, delete, optional chaining, and computed keys natively", async () => {
    const source = `
      type Key = "a" | "b";
      let store: Record<string, { value: number }> = {};

      export const put = (key: Key, value: 1 | 2) => {
        store = { ...store, [key]: { value } };
      };

      export const remove = (key: Key) => {
        if (store[key]?.value === undefined) return;
        delete store[key];
      };

      export const bounded = () => Object.keys(store).length <= 2;
      export const positiveValues = () =>
        Object.keys(store).every((key) => (store[key]?.value ?? 0) > 0);
    `;
    const { compiled, result } = await runModel(source, "record-ops.ts");
    const programCode = compiled.loadModule("ProgramCode") ?? "";
    expect(programCode).toContain("LObjectKeys");
    expect(programCode).toContain("LDelete");
    expect(programCode).toContain("put(key, value) == model' \\in ApplyTo(NativeStep");
    expect(programCode).toContain("remove(key_1) == model' \\in ApplyTo(NativeStep");
    expect(programCode).toContain("bounded == ApplyTo(NativeCheck");
    expect(programCode).toContain("positiveValues == ApplyTo(NativeCheck");
    expect(result.status).toBe("success");
    expect(result.distinctStates).toBe(13);
  });

  it("lowers pure for-of, indexed for, continue, and reduce natively", async () => {
    const source = `
      let items: number[] = [];

      export const push = (value: 1 | 2) => {
        if (items.length >= 3) return;
        items = [...items, value];
      };

      export const allPositive = () => {
        for (const item of items) {
          if (item === 1) continue;
          if (item <= 0) return false;
        }
        return true;
      };

      export const nonZeroSteps = () => {
        for (let index = 0; index < items.length; index += 1) {
          if (items[index] === 2) continue;
          if (items[index] <= 0) return false;
        }
        return true;
      };

      export const totalBounded = () => items.reduce((sum, item) => sum + item, 0) <= 6;
    `;
    const { compiled, result } = await runModel(source, "loops-reduce.ts");
    const programCode = compiled.loadModule("ProgramCode") ?? "";
    expect(programCode).toContain("LForOf");
    expect(programCode).toContain("LForRange");
    expect(programCode).toContain("LReduce");
    expect(programCode).toContain("allPositive == ApplyTo(NativeCheck");
    expect(programCode).toContain("nonZeroSteps == ApplyTo(NativeCheck");
    expect(programCode).toContain("totalBounded == ApplyTo(NativeCheck");
    expect(result.status).toBe("success");
    expect(result.distinctStates).toBe(15);
  });

  it("preserves Object.prototype lookup semantics on missing keys", async () => {
    const source = `
      let bag: Record<string, number> = {};

      export const set = (key: "x") => {
        if (bag[key] !== undefined) return;
        bag[key] = 1;
      };

      export const protoPresent = () =>
        bag["missing"] === undefined && typeof bag["toString"] === "function";
    `;
    const { result } = await runModel(source, "proto-lookup.ts");
    expect(result.status).toBe("success");
    expect(result.distinctStates).toBe(2);
  });
});

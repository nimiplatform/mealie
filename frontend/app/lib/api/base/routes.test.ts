import { describe, expect, it, vi } from "vitest";
import { PublicFoodsApi } from "../public/explore/foods";
import { FoodAPI } from "../user/recipe-foods";
import type { ApiRequestInstance } from "../types/non-generated";
import { route } from ".";

describe("UrlBuilder", () => {
  it("basic query parameter", () => {
    const result = route("/test", { a: "b" });
    expect(result).toBe("/test?a=b");
  });

  it("multiple query parameters", () => {
    const result = route("/test", { a: "b", c: "d" });
    expect(result).toBe("/test?a=b&c=d");
  });

  it("no query parameters", () => {
    const result = route("/test");
    expect(result).toBe("/test");
  });

  it("list-like query parameters", () => {
    const result = route("/test", { a: ["b", "c"] });
    expect(result).toBe("/test?a=b&a=c");
  });
});

describe("food routes", () => {
  it("keeps public groups separate from the signed-in kitchen", async () => {
    const get = vi.fn();
    const requests = { get } as unknown as ApiRequestInstance;
    await new PublicFoodsApi(requests, "garden").getOne("tomato");
    await new FoodAPI(requests).getOne("tomato");
    expect(get.mock.calls.map(([url]) => url)).toEqual([
      "/api/explore/groups/garden/foods/tomato",
      "/api/foods/tomato",
    ]);
  });
});

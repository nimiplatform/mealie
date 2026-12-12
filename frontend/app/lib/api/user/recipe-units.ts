import { BaseCRUDAPI } from "../base/base-clients";
import type { IngredientUnitCreate, IngredientUnitMerge, IngredientUnitOut } from "~/lib/api/types/recipe";
import type { SuccessResponse } from "~/lib/api/types/response";

const prefix = "/api";

const routes = {
  unit: `${prefix}/units`,
  unitsUnit: (tag: string) => `${prefix}/units/${tag}`,
  merge: `${prefix}/units/merge`,
};

export class UnitAPI extends BaseCRUDAPI<IngredientUnitCreate, IngredientUnitOut> {
  baseRoute: string = routes.unit;
  itemRoute = routes.unitsUnit;

  merge(fromId: string, toId: string) {
    return this.requests.put<SuccessResponse, IngredientUnitMerge>(routes.merge, { fromUnit: fromId, toUnit: toId });
  }
}

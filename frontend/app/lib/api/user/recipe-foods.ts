import { BaseCRUDAPI } from "../base/base-clients";
import type { IngredientFoodCreate, IngredientFoodMerge, IngredientFoodOut } from "~/lib/api/types/recipe";
import type { SuccessResponse } from "~/lib/api/types/response";

const prefix = "/api";

const routes = {
  food: `${prefix}/foods`,
  foodsFood: (tag: string) => `${prefix}/foods/${tag}`,
  foodsEmpty: `${prefix}/foods/empty`,
  merge: `${prefix}/foods/merge`,
};

export class FoodAPI extends BaseCRUDAPI<IngredientFoodCreate, IngredientFoodOut> {
  baseRoute: string = routes.food;
  itemRoute = routes.foodsFood;

  async getEmpty() {
    return await this.requests.get<IngredientFoodOut[]>(routes.foodsEmpty);
  }

  merge(fromId: string, toId: string) {
    return this.requests.put<SuccessResponse, IngredientFoodMerge>(routes.merge, { fromFood: fromId, toFood: toId });
  }
}

import { BaseCRUDAPIReadOnly } from "~/lib/api/base/base-clients";
import { CookBookOut } from "~/lib/api/types/cookbook";
import { ApiRequestInstance } from "~/lib/api/types/non-generated";

const prefix = "/api";
const exploreGroupSlug = (groupSlug: string | number) => `${prefix}/explore/groups/${groupSlug}`

const routes = {
    cookbooksGroupSlug: (groupSlug: string | number) => `${exploreGroupSlug(groupSlug)}/cookbooks`,
    cookbooksGroupSlugCookbookId: (groupSlug: string | number, cookbookId: string | number) => `${exploreGroupSlug(groupSlug)}/cookbooks/${cookbookId}`,
};

export class PublicCookbooksApi extends BaseCRUDAPIReadOnly<CookBookOut> {
    readonly baseRoute;
    readonly itemRoute;

    constructor(requests: ApiRequestInstance, groupSlug: string) {
      super(requests);
      this.baseRoute = routes.cookbooksGroupSlug(groupSlug);
      this.itemRoute = (itemId: string | number) => routes.cookbooksGroupSlugCookbookId(groupSlug, itemId);
    }
}

import { BaseCRUDAPIReadOnly } from "~/lib/api/base/base-clients";
import { MultiPurposeLabelOut } from "~/lib/api/types/labels";
import { ApiRequestInstance } from "~/lib/api/types/non-generated";

const prefix = "/api";
const exploreGroupSlug = (groupSlug: string | number) => `${prefix}/explore/groups/${groupSlug}`

const routes = {
    labelsGroupSlug: (groupSlug: string | number) => `${exploreGroupSlug(groupSlug)}/labels`,
    labelsGroupSlugLabelId: (groupSlug: string | number, labelId: string | number) => `${exploreGroupSlug(groupSlug)}/labels/${labelId}`,
};

export class PublicLabelsApi extends BaseCRUDAPIReadOnly<MultiPurposeLabelOut> {
    readonly baseRoute;
    readonly itemRoute;

    constructor(requests: ApiRequestInstance, groupSlug: string) {
      super(requests);
      this.baseRoute = routes.labelsGroupSlug(groupSlug);
      this.itemRoute = (itemId: string | number) => routes.labelsGroupSlugLabelId(groupSlug, itemId);
    }
}

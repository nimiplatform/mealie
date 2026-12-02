import type { NimiAppScope } from '@nimiplatform/kit/core/app-session';
const id = 'io.github.nimiplatform.mealie.kitchen.v1';
export async function primaryKitchen(scope: NimiAppScope) {
  const targets = (await scope.client.integration.listCatalog()).filter(t => t.kind === 'app' && t.available && t.integrationId === id && t.permittedOperations.includes('kitchen.link'));
  scope.signal.throwIfAborted();
  if (targets.length !== 1) throw new Error(targets.length ? 'Select one primary Mealie kitchen in Home.' : 'Open Mealie on your PC and grant this Web source access to the kitchen operations in Home.');
  return targets[0];
}
/** Poll the accepted call; never resubmit a write on recovery. */
export async function kitchenCall(scope: NimiAppScope, targetRef: string, operation: string, input: object) {
  scope.signal.throwIfAborted();
  const api = scope.client.integration;
  let result = await api.invoke({ targetRef, operation: 'kitchen.' + operation, inputJson: JSON.stringify(input) });
  try {
    while (result.status === 'accepted') {
      scope.signal.throwIfAborted();
      await new Promise(resolve => setTimeout(resolve, 180));
      scope.signal.throwIfAborted();
      result = await api.getCall({ callId: result.callId });
    }
    scope.signal.throwIfAborted();
    if (result.status !== 'completed') throw new Error(result.errorCode || result.status);
    return JSON.parse(result.resultJson);
  } finally {
    if (result.status === 'accepted') void api.cancelCall({ callId: result.callId }).catch(() => undefined);
  }
}

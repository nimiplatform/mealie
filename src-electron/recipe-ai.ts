import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import { extractNimiRuntimeSpeechTranscriptionOutput } from '@nimiplatform/sdk/features/generation';
import { observeNimiRuntimeScenarioJob } from '@nimiplatform/sdk/runtime';
import { ScenarioType } from '@nimiplatform/sdk/runtime/generated';
import { createNimiLocalAppRuntimeScenarioJobClient, type NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import type { NimiJsonObject } from '@nimiplatform/sdk/contracts';

type Services = NimiElectronAppBusinessServices;
const AI_SLOTS = {
  text: 'main',
  transcribe: 'transcribe',
} as const;

export async function kitchenModelFlags(services: Pick<Services, 'aiConfig'>) {
  const [textSlot, transcribeSlot] = await Promise.all([
    services.aiConfig.get({ slotId: AI_SLOTS.text }),
    services.aiConfig.get({ slotId: AI_SLOTS.transcribe }),
  ]);
  const text = textSlot.effectiveSelections.find(s => s.capabilityContract === 'text.generate' && s.state === 'ready');
  const r = text?.resource;
  const image = r?.oneofKind === 'local' ? r.local.configuredFeatures.includes('input.image') && r.local.implementationSupportedFeatures.includes('input.image')
    : r?.oneofKind === 'cloud' ? r.cloud.target.supportedFeatures.includes('input.image')
    : r?.oneofKind === 'external' && r.external.target.supportedFeatures.includes('input.image');
  const audio = transcribeSlot.effectiveSelections.find(s => s.capabilityContract === 'audio.transcribe' && s.state === 'ready');
  return [text && 'text', image && 'image', audio && 'audio'].filter(Boolean).join(' ');
}

function media(value: unknown) {
  if (typeof value !== 'string' || !value.length || value.length > 44_739_244) throw new Error('Invalid recipe media size');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw new Error('Invalid recipe media encoding');
  return bytes;
}

/** Two private Mealie worker requests, never an arbitrary Runtime method or model route. */
export async function runRecipeAI(services: Pick<Services, 'ai'>, operation: string, input: unknown, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid recipe request');
  const data = input as Record<string, unknown>;
  if (operation === 'recipe.structure') {
    if (Object.keys(data).sort().join(',') !== 'images,instructions,name,schema,source'
      || typeof data.instructions !== 'string' || typeof data.source !== 'string' || typeof data.name !== 'string'
      || !data.schema || typeof data.schema !== 'object' || Array.isArray(data.schema) || !Array.isArray(data.images)) throw new Error('Invalid recipe structure input');
    const parts: NonNullable<NimiLocalAppTextTurnInput['messages'][number]['parts']>[number][] = [];
    if (data.source) parts.push({ type: 'text', text: data.source });
    for (const image of data.images) {
      signal.throwIfAborted();
      const { artifactId } = await services.ai.artifacts.uploadStream({ mimeType: 'image/jpeg', body: media(image), signal });
      parts.push({ type: 'artifact-ref', artifactId, mediaType: 'image/jpeg' });
    }
    signal.throwIfAborted();
    const { output } = await services.ai.scenario.execute({ type: 'text-generate',
      // A constrained local decoder enforces syntax but does not teach the model what the
      // fields mean. Supply Mealie's same schema to the model, not just to the decoder.
      messages: [{ role: 'system', text: `${data.instructions}\n\nReturn the complete JSON object described by this recipe workflow schema. Do not omit source ingredients or instructions.\n${JSON.stringify(data.schema)}` },
        data.images.length ? { role: 'user', text: '', parts } : { role: 'user', text: data.source }],
      responseFormat: { type: 'json-schema', name: data.name, schema: data.schema as NimiJsonObject, strict: true },
    }, { signal, selection: { slotId: AI_SLOTS.text } });
    signal.throwIfAborted();
    if (output.type !== 'text-generate' || output.finishReason !== 'stop' || output.items.some(i => i.type === 'tool-call')) throw new Error('Recipe generation did not complete');
    const text = output.items.filter(i => i.type === 'text').map(i => i.text).join('');
    if (!text.trim()) throw new Error('Recipe generation returned no text');
    return text;
  }
  if (operation !== 'recipe.transcribe' || Object.keys(data).join() !== 'mp3') throw new Error('Invalid recipe operation');
  const { artifactId } = await services.ai.artifacts.uploadStream({ mimeType: 'audio/mpeg', body: media(data.mp3), signal });
  signal.throwIfAborted();
  const { job } = await services.ai.scenarioJobs.submit({ type: 'speech-transcribe', mimeType: 'audio/mpeg',
    inputs: [{ role: 'source', mediaKind: 'audio', ref: { artifactId } }], prompt: '', language: '', responseFormat: '' },
    { selection: { slotId: AI_SLOTS.transcribe } });
  const result = await observeNimiRuntimeScenarioJob({ ai: createNimiLocalAppRuntimeScenarioJobClient(services.ai, { slotId: AI_SLOTS.transcribe }),
    jobId: job.jobId, scenarioType: ScenarioType.SPEECH_TRANSCRIBE, signal, cancelSignal: signal, abortReason: 'Mealie import canceled' });
  signal.throwIfAborted();
  const { text } = extractNimiRuntimeSpeechTranscriptionOutput(result.output);
  if (!text.trim()) throw new Error('Recipe audio produced no transcript');
  return text;
}

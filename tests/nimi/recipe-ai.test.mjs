import assert from 'node:assert/strict';
import test from 'node:test';
import { kitchenModelFlags, runRecipeAI } from '../../dist-electron/recipe-ai.js';

const signal = new AbortController().signal;
const input = { images: [], instructions: 'Transcribe ingredients.', source: '一杯水', name: 'Recipe', schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } };
test('recipe text and photo use the same configured scenario and preserve Unicode', async () => {
  const calls = [];
  const ai = { artifacts: { async uploadStream({ body, mimeType, signal: uploadSignal }) { assert.equal(uploadSignal, signal); assert.deepEqual([...body], [255,216,255]); assert.equal(mimeType,'image/jpeg'); return { artifactId: 'source-photo' }; } },
    scenario: { async execute(request, options) { calls.push(request); assert.equal(options.signal,signal); return { output:{ type:'text-generate', finishReason:'stop', items:[{type:'text',text:'{"name":"汤"}'}] } }; } } };
  const out = await runRecipeAI({ ai },'recipe.structure',{ ...input, images:['/9j/'] },signal);
  assert.equal(JSON.parse(out).name,'汤'); assert.equal(calls.length,1);
  assert.deepEqual(calls[0].messages[1].parts,[{type:'text',text:'一杯水'},{type:'artifact-ref',artifactId:'source-photo',mediaType:'image/jpeg'}]);
  assert.deepEqual(calls[0].responseFormat,{ type:'json-schema', name:'Recipe', schema:input.schema, strict:true });
});
test('cancellation, invalid media and incomplete generations fail without a substitute result', async () => {
  await assert.rejects(runRecipeAI({},'recipe.structure',input,AbortSignal.abort()));
  await assert.rejects(runRecipeAI({ ai:{artifacts:{}} },'recipe.structure',{...input,images:['?']},signal),/encoding/);
  await assert.rejects(runRecipeAI({ ai:{scenario:{execute:async()=>({output:{type:'text-generate',finishReason:'length',items:[{type:'text',text:'partial'}]}})}} },'recipe.structure',input,signal),/did not complete/);
});
test('image availability requires configured and supported local image input and queries declared slots directly', async () => {
  const queriedSlots = [];
  const flags = (supported, audioState = 'unavailable') => kitchenModelFlags({
    aiConfig: {
      get: async (input) => {
        assert.ok(input && typeof input.slotId === 'string', 'kitchenModelFlags must pass explicit slotId');
        queriedSlots.push(input.slotId);
        if (input.slotId === 'main') {
          return {
            effectiveSelections: [{
              capabilityContract: 'text.generate',
              state: 'ready',
              resource: {
                oneofKind: 'local',
                local: { configuredFeatures: ['input.image'], implementationSupportedFeatures: supported },
              },
            }],
          };
        }
        if (input.slotId === 'transcribe') {
          return {
            effectiveSelections: [{ capabilityContract: 'audio.transcribe', state: audioState }],
          };
        }
        assert.fail('Unexpected slotId: ' + input.slotId);
      },
    },
  });
  assert.equal(await flags([]), 'text');
  assert.equal(await flags(['input.image']), 'text image');
  assert.equal(await flags(['input.image'], 'ready'), 'text image audio');
  assert.deepEqual(queriedSlots, ['main', 'transcribe', 'main', 'transcribe', 'main', 'transcribe']);
});
test('an empty transcription slot permits text import but a failed read is not an empty slot', async () => {
  const flags = (getTranscription) => kitchenModelFlags({ aiConfig: {
    async get({ slotId }) {
      if (slotId === 'transcribe') return getTranscription();
      assert.equal(slotId, 'main');
      return { effectiveSelections: [{ capabilityContract: 'text.generate', state: 'ready' }] };
    },
  } });
  assert.equal(await flags(() => ({ effectiveSelections: [] })), 'text');
  await assert.rejects(flags(() => { throw new Error('connection lost'); }), /connection lost/);
});
test('recipe structure passes the declared main AI slot selection', async () => {
  let receivedSelection;
  const ai = {
    scenario: {
      async execute(_request, options) {
        receivedSelection = options?.selection;
        return { output: { type: 'text-generate', finishReason: 'stop', items: [{ type: 'text', text: '{"name":"Soup"}' }] } };
      },
    },
  };
  await runRecipeAI({ ai }, 'recipe.structure', input, signal);
  assert.deepEqual(receivedSelection, { slotId: 'main' });
});

/// <reference lib="webworker" />

import {
  calculateUtilityProjection, packUtilityProjectionResult, utilityProjectionOutputTransfers,
  type UtilityProjectionWorkerRequest, type UtilityProjectionWorkerResponse
} from './utility-projection-worker.contract';

addEventListener('message', ({ data }: MessageEvent<UtilityProjectionWorkerRequest>) => {
  let response: UtilityProjectionWorkerResponse;
  try {
    response = packUtilityProjectionResult(calculateUtilityProjection(data));
  } catch (error) {
    response = { kind: 'result', result: { identity: data.request.identity, state: 'error',
      message: error instanceof Error ? error.message : 'The utility chart could not be prepared.' } };
  }
  postMessage(response, utilityProjectionOutputTransfers(response));
});

/// <reference lib="webworker" />

import { calculateUtilityHistory, type UtilityHistoryWorkerRequest, type UtilityHistoryWorkerResponse } from './utility-history-worker.contract';

addEventListener('message', ({ data }: MessageEvent<UtilityHistoryWorkerRequest>) => {
  let response: UtilityHistoryWorkerResponse;
  try {
    response = { key: data.key, state: 'ready', months: calculateUtilityHistory(data) };
  } catch {
    response = { key: data.key, state: 'error', message: 'Calendarized utility history could not be calculated.' };
  }
  postMessage(response);
});

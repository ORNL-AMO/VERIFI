import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class EmissionsAssets {
  /** XHR supports the relative file URLs used by the Electron renderer as well as HTTP. */
  template(signal?: AbortSignal): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const cancelled = () => signal?.reason ?? new DOMException('Export cancelled.', 'AbortError');
      if (signal?.aborted) { reject(cancelled()); return; }
      const request = new XMLHttpRequest();
      const abort = () => request.abort();
      const cleanup = () => signal?.removeEventListener('abort', abort);
      const failed = () => {
        cleanup();
        reject(new Error('The bundled DOE Emissions Excel template could not be loaded. Reload VERIFI and try again.'));
      };
      request.open('GET', 'assets/csv_templates/Emissions-Reporting.xlsx', true);
      request.responseType = 'arraybuffer';
      request.timeout = 30000;
      request.onload = () => {
        const valid = (request.status >= 200 && request.status < 300) || request.status === 0;
        if (!valid || !(request.response instanceof ArrayBuffer) || !request.response.byteLength) failed();
        else { cleanup(); resolve(request.response); }
      };
      request.onerror = request.ontimeout = failed;
      request.onabort = () => { cleanup(); reject(cancelled()); };
      signal?.addEventListener('abort', abort, { once: true });
      try { request.send(); } catch { failed(); }
    });
  }
}

import {
  HttpInterceptorFn,
  HttpErrorResponse,
  HttpContextToken,
  HttpResponse,
} from '@angular/common/http';
import { inject, PLATFORM_ID, Injector } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ToastrService } from 'ngx-toastr';
import { catchError, from, of, switchMap, throwError } from 'rxjs';
import { TranslateServiceService } from '../services/translate-service.service';
import {
  extractUnsuccessfulResponseBody,
  getHttpFallbackMessage,
  isPublicAuthUrl,
  isSilentNoDataMessage,
  markErrorAsHandled,
  parseApiError,
} from '../utils/api-error.utils';

/**
 * HttpContextToken to allow specific requests to opt-out of global error toasts.
 * Usage:
 * this.http.get('/api/example', {
 *   context: new HttpContext().set(SKIP_GLOBAL_ERROR_HANDLING, true)
 * })
 */
export const SKIP_GLOBAL_ERROR_HANDLING = new HttpContextToken<boolean>(
  () => false,
);

function normalizeBlobError(
  error: HttpErrorResponse,
): Promise<HttpErrorResponse> {
  if (!(error.error instanceof Blob)) {
    return Promise.resolve(error);
  }
  return error.error
    .text()
    .then((text) => {
      let parsedBody: unknown = text;
      const trimmed = text.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
          parsedBody = JSON.parse(trimmed);
        } catch {
          parsedBody = text;
        }
      }
      return new HttpErrorResponse({
        error: parsedBody,
        headers: error.headers,
        status: error.status,
        statusText: error.statusText,
        url: error.url || undefined,
      });
    })
    .catch(() => error);
}

export const globalHandlerInterceptor: HttpInterceptorFn = (req, next) => {
  const toastr = inject(ToastrService);
  const injector = inject(Injector);
  const platformId = inject(PLATFORM_ID);

  return next(req).pipe(
    switchMap((event) => {
      if (event instanceof HttpResponse) {
        const failureBody = extractUnsuccessfulResponseBody(event.body);
        if (failureBody) {
          return throwError(
            () =>
              new HttpErrorResponse({
                error: failureBody,
                headers: event.headers,
                status: event.status,
                statusText: event.statusText || 'API Error',
                url: event.url || req.url,
              }),
          );
        }
      }
      return of(event);
    }),
    catchError((rawError: HttpErrorResponse) => {
      const error$ =
        rawError?.error instanceof Blob
          ? from(normalizeBlobError(rawError))
          : of(rawError);

      return error$.pipe(
        switchMap((error: HttpErrorResponse) => {
          // 1. Skip global toast if the request explicitly opts out
          if (req.context.get(SKIP_GLOBAL_ERROR_HANDLING)) {
            return throwError(() => error);
          }

          // 2. Skip 401 errors on protected endpoints (handled by authInterceptor token refresh)
          if (error.status === 401 && !isPublicAuthUrl(req.url)) {
            return throwError(() => error);
          }

          // 3. Only perform Toastr and UI interactions on the browser platform
          if (isPlatformBrowser(platformId)) {
            const translateService = injector.get(TranslateServiceService);
            const lang = translateService.getCurrentLanguage() || 'en';
            const isRtl = document.documentElement.dir === 'rtl';
            const isAr = lang === 'ar' || isRtl;

            const parsed = parseApiError(error);

            if (parsed.traceId) {
              console.error('[API Error]', {
                url: req.url,
                status: error.status,
                traceId: parsed.traceId,
                codes: parsed.codes,
                messages: parsed.messages,
              });
            }

            let errorMsgs: string[];
            if (error.status === 0) {
              errorMsgs = [getHttpFallbackMessage(0, isAr)];
            } else if (parsed.messages.length > 0) {
              errorMsgs = parsed.messages;
            } else {
              errorMsgs = [getHttpFallbackMessage(error.status, isAr)];
            }

            const filteredMsgs = errorMsgs.filter(
              (msg) => !isSilentNoDataMessage(msg),
            );

            filteredMsgs.forEach((msg) => {
              toastr.error(msg, isAr ? 'خطأ' : 'Error', {
                closeButton: true,
                timeOut: 5000,
                progressBar: true,
              });
            });

            // Preserve the original error body so components can inspect message/codes/fieldErrors,
            // while marking it as handled so they avoid showing duplicate error toasts.
            markErrorAsHandled(error);
          }

          return throwError(() => error);
        }),
      );
    }),
  );
};

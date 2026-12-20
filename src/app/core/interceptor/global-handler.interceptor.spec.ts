import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpContext,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ToastrService } from 'ngx-toastr';
import {
  globalHandlerInterceptor,
  SKIP_GLOBAL_ERROR_HANDLING,
} from './global-handler.interceptor';
import { TranslateServiceService } from '../services/translate-service.service';
import {
  getApiErrorMessage,
  isErrorAlreadyHandled,
} from '../utils/api-error.utils';

describe('globalHandlerInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let toastrSpy: jasmine.SpyObj<ToastrService>;

  const sampleBackendError = {
    success: false,
    message: 'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
    errors: [
      {
        code: 'INVALID_REQUEST',
        message: 'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
      },
    ],
    traceId: '40002285-0804-6000-b63f-84710c7967bb',
  };

  beforeEach(() => {
    toastrSpy = jasmine.createSpyObj('ToastrService', ['error']);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([globalHandlerInterceptor])),
        provideHttpClientTesting(),
        { provide: ToastrService, useValue: toastrSpy },
        {
          provide: TranslateServiceService,
          useValue: { getCurrentLanguage: () => 'ar' },
        },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should display the exact error message once for HTTP 400 unified API error and preserve error.error', () => {
    let caughtError: HttpErrorResponse | null = null;

    http.post('/api/upload', {}).subscribe({
      error: (err) => (caughtError = err),
    });

    const req = httpMock.expectOne('/api/upload');
    req.flush(sampleBackendError, { status: 400, statusText: 'Bad Request' });

    expect(toastrSpy.error).toHaveBeenCalledTimes(1);
    expect(toastrSpy.error).toHaveBeenCalledWith(
      sampleBackendError.message,
      'خطأ',
      jasmine.objectContaining({ closeButton: true, progressBar: true }),
    );
    expect(caughtError).toBeTruthy();
    expect(isErrorAlreadyHandled(caughtError)).toBeTrue();
    expect(getApiErrorMessage(caughtError)).toBe(sampleBackendError.message);
  });

  it('should handle HTTP 200 responses with success:false as errors and display message', () => {
    let caughtError: HttpErrorResponse | null = null;
    let nextCalled = false;

    http.post('/api/upload-200', {}).subscribe({
      next: () => (nextCalled = true),
      error: (err) => (caughtError = err),
    });

    const req = httpMock.expectOne('/api/upload-200');
    req.flush(sampleBackendError, { status: 200, statusText: 'OK' });

    expect(nextCalled).toBeFalse();
    expect(caughtError).toBeTruthy();
    expect(toastrSpy.error).toHaveBeenCalledTimes(1);
    expect(toastrSpy.error).toHaveBeenCalledWith(
      sampleBackendError.message,
      'خطأ',
      jasmine.any(Object),
    );
  });

  it('should parse JSON string error bodies when responseType is text', () => {
    http.post('/api/upload-text', {}, { responseType: 'text' }).subscribe({
      error: () => {},
    });

    const req = httpMock.expectOne('/api/upload-text');
    req.flush(JSON.stringify(sampleBackendError), {
      status: 400,
      statusText: 'Bad Request',
    });

    expect(toastrSpy.error).toHaveBeenCalledTimes(1);
    expect(toastrSpy.error).toHaveBeenCalledWith(
      sampleBackendError.message,
      'خطأ',
      jasmine.any(Object),
    );
  });

  it('should skip toastr when SKIP_GLOBAL_ERROR_HANDLING is set while preserving the error', () => {
    let caughtError: HttpErrorResponse | null = null;

    http
      .post('/api/custom', {}, {
        context: new HttpContext().set(SKIP_GLOBAL_ERROR_HANDLING, true),
      })
      .subscribe({
        error: (err) => (caughtError = err),
      });

    const req = httpMock.expectOne('/api/custom');
    req.flush(sampleBackendError, { status: 400, statusText: 'Bad Request' });

    expect(toastrSpy.error).not.toHaveBeenCalled();
    expect(getApiErrorMessage(caughtError)).toBe(sampleBackendError.message);
  });

  it('should show error message for 401 on public login endpoint but skip 401 on protected endpoints', () => {
    http.post('/api/authentication/login', {}).subscribe({ error: () => {} });
    const loginReq = httpMock.expectOne('/api/authentication/login');
    loginReq.flush(
      {
        success: false,
        message: 'كلمة المرور غير صحيحة',
        errors: [{ code: 'UNAUTHORIZED', message: 'كلمة المرور غير صحيحة' }],
      },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(toastrSpy.error).toHaveBeenCalledTimes(1);
    expect(toastrSpy.error).toHaveBeenCalledWith(
      'كلمة المرور غير صحيحة',
      'خطأ',
      jasmine.any(Object),
    );

    toastrSpy.error.calls.reset();

    http.get('/api/doctor-app/profile').subscribe({ error: () => {} });
    const protectedReq = httpMock.expectOne('/api/doctor-app/profile');
    protectedReq.flush(
      { success: false, message: 'Unauthorized' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(toastrSpy.error).not.toHaveBeenCalled();
  });
});

import { HttpErrorResponse } from '@angular/common/http';
import {
  extractUnsuccessfulResponseBody,
  getApiErrorMessage,
  isErrorAlreadyHandled,
  isPublicAuthUrl,
  markErrorAsHandled,
  parseApiError,
} from './api-error.utils';

describe('api-error.utils', () => {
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

  it('should parse unified API error envelope and deduplicate identical message/errors', () => {
    const httpError = new HttpErrorResponse({
      status: 400,
      error: sampleBackendError,
    });

    const parsed = parseApiError(httpError);
    expect(parsed.message).toBe(
      'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
    );
    expect(parsed.messages).toEqual([
      'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
    ]);
    expect(parsed.codes).toEqual(['INVALID_REQUEST']);
    expect(parsed.traceId).toBe('40002285-0804-6000-b63f-84710c7967bb');
    expect(parsed.fieldErrors).toEqual({});
  });

  it('should parse JSON-encoded error strings (e.g. responseType: text)', () => {
    const httpError = new HttpErrorResponse({
      status: 400,
      error: JSON.stringify(sampleBackendError),
    });

    const parsed = parseApiError(httpError);
    expect(parsed.message).toBe(
      'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
    );
    expect(parsed.messages).toEqual([
      'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
    ]);
    expect(parsed.codes).toEqual(['INVALID_REQUEST']);
    expect(parsed.traceId).toBe('40002285-0804-6000-b63f-84710c7967bb');
  });

  it('should prefer top-level message over error code when error items have no message', () => {
    const httpError = new HttpErrorResponse({
      status: 400,
      error: {
        success: false,
        message: 'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
        errors: [{ code: 'INVALID_REQUEST' }],
        traceId: 'trace-123',
      },
    });

    const parsed = parseApiError(httpError);
    expect(parsed.messages).toEqual([
      'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
    ]);
    expect(parsed.codes).toEqual(['INVALID_REQUEST']);
  });

  it('should extract multiple field errors and map them to fieldErrors', () => {
    const httpError = new HttpErrorResponse({
      status: 422,
      error: {
        success: false,
        message: 'فشل التحقق من البيانات',
        errors: [
          {
            code: 'INVALID_FILE',
            field: 'NationalIdFrontUrl',
            message: 'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
          },
          {
            code: 'FILE_TOO_LARGE',
            field: 'BachelorCerificate',
            message: 'حجم الملف يتجاوز الحد المسموح.',
          },
        ],
      },
    });

    const parsed = parseApiError(httpError);
    expect(parsed.messages).toEqual([
      'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
      'حجم الملف يتجاوز الحد المسموح.',
    ]);
    expect(parsed.fieldErrors).toEqual({
      NationalIdFrontUrl:
        'نوع الملف غير مسموح. الأنواع المسموح بها: PDF, JPG, PNG.',
      BachelorCerificate: 'حجم الملف يتجاوز الحد المسموح.',
    });
  });

  it('should support legacy dictionary errors object', () => {
    const httpError = new HttpErrorResponse({
      status: 400,
      error: {
        errors: {
          Email: ['البريد الإلكتروني غير صالح'],
          Phone: ['رقم الهاتف مطلوب'],
        },
      },
    });

    const parsed = parseApiError(httpError);
    expect(parsed.messages).toEqual([
      'البريد الإلكتروني غير صالح',
      'رقم الهاتف مطلوب',
    ]);
    expect(parsed.fieldErrors).toEqual({
      Email: 'البريد الإلكتروني غير صالح',
      Phone: 'رقم الهاتف مطلوب',
    });
  });

  it('should detect HTTP 200 success:false bodies as failures', () => {
    expect(extractUnsuccessfulResponseBody(sampleBackendError)).toEqual(
      sampleBackendError,
    );
    expect(
      extractUnsuccessfulResponseBody(JSON.stringify(sampleBackendError)),
    ).toEqual(sampleBackendError);
    expect(
      extractUnsuccessfulResponseBody({ success: true, data: {} }),
    ).toBeNull();
  });

  it('should mark and check globally handled errors without mutating error.error', () => {
    const httpError = new HttpErrorResponse({
      status: 400,
      error: sampleBackendError,
    });

    expect(isErrorAlreadyHandled(httpError)).toBeFalse();
    markErrorAsHandled(httpError);
    expect(isErrorAlreadyHandled(httpError)).toBeTrue();
    expect(getApiErrorMessage(httpError)).toBe(sampleBackendError.message);
  });

  it('should identify public auth URLs accurately', () => {
    expect(isPublicAuthUrl('https://api.example.com/api/authentication/login')).toBeTrue();
    expect(isPublicAuthUrl('https://api.example.com/api/authentication/doctor/login')).toBeTrue();
    expect(isPublicAuthUrl('https://api.example.com/api/authentication/otp-confirm')).toBeTrue();
    expect(isPublicAuthUrl('https://api.example.com/api/authentication/change-mobile-number/otp-confirm')).toBeFalse();
    expect(isPublicAuthUrl('https://api.example.com/api/authentication/refresh-login')).toBeFalse();
    expect(isPublicAuthUrl('https://api.example.com/api/doctor-app/doctor')).toBeFalse();
  });
});

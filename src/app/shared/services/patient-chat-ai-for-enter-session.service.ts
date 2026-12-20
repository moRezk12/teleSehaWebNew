import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Environment } from '../../../environments/environment.development';
import { IApiResponse } from '../../core/models/api-response';
import { SKIP_GLOBAL_ERROR_HANDLING } from '../../core/interceptor/global-handler.interceptor';
import { Observable } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class PatientChatAiForEnterSessionService {
  constructor(readonly http: HttpClient) {}

  // Get Patient Complaint
  getPatientComplaint(): Observable<IApiResponse<any>> {
    return this.http.get<IApiResponse<any>>(`${Environment.apiUrl}/api/patient-complaint`);
  }

  // START complaint
  startPatientComplaint(text: string, appointmentId: number): Observable<IApiResponse<any>> {
    return this.http.post<IApiResponse<any>>(
      `${Environment.apiUrl}/api/patient-complaint/start/${appointmentId}`,
      JSON.stringify(text), // 👈 مهم جدًا
      {
        headers: {
          'Content-Type': 'application/json',
        },
        context: new HttpContext().set(SKIP_GLOBAL_ERROR_HANDLING, true),
      },
    );
  }

  // CONTINUE complaint
  patientComplaint(text: string, complaintId: string): Observable<IApiResponse<any>> {
    return this.http.post<IApiResponse<any>>(
      `${Environment.apiUrl}/api/patient-complaint/${complaintId}`,
      JSON.stringify(text),
      {
        headers: {
          'Content-Type': 'application/json',
        },
        context: new HttpContext().set(SKIP_GLOBAL_ERROR_HANDLING, true),
      },
    );
  }
}

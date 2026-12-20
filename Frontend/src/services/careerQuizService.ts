// Read-only client for the archive of the retired /career-test form: /dashboard/career-quiz lists a signed-in user's
// old results (GET /api/career-quiz/mine, Backend/src/routes/careerQuiz.ts). New career checks go through Aia's free
// diagnostic (/skill-test, src/services/skillDiagnosticService.ts); the old submit helper was removed with the form.
import apiClient from './apiClient';
import { CareerQuizSubmission } from '../types/careerQuiz';

export async function getMyCareerQuizSubmissions(): Promise<CareerQuizSubmission[]> {
  const response = await apiClient.get<{ data: CareerQuizSubmission[] }>('/career-quiz/mine');
  return response.data.data;
}

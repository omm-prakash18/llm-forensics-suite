import axios from 'axios';

// Configure with VITE_API_URL (see .env.example). Defaults to the local FastAPI server.
export const API_BASE = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

export const api = axios.create({ baseURL: API_BASE, timeout: 45000 });

/** Turn an axios/fetch error into a short, human-readable message. */
export function errorMessage(err) {
  if (!err) return 'Something went wrong.';
  if (err.code === 'ECONNABORTED') return 'The analysis timed out. Try a shorter text or retry.';
  const detail = err.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return detail[0].msg;
  if (err.response) return `Server error (${err.response.status}).`;
  if (err.request || err.code === 'ERR_NETWORK') {
    return `Cannot reach the backend at ${API_BASE}. Is the API server running?`;
  }
  return err.message || 'Something went wrong.';
}

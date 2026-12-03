import axios from 'axios';

const api = axios.create({
  baseURL: '/api', // Vite dev proxy -> Django :8000
  withCredentials: true,
});

export function getCookie(name) {
  const m = document.cookie.match(new RegExp('(^|;\\s*)' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[2]) : '';
}

api.interceptors.request.use((config) => {
  const csrf = getCookie('csrftoken');
  if (csrf) config.headers['X-CSRFToken'] = csrf;
  return config;
});

export default api;

export type AppEnvironment = 'testing' | 'production';

export const PRODUCTION_FRONTEND_URL = 'https://ticktick.vercel.app';
export const TESTING_FRONTEND_URL = 'http://localhost:3000';

export const getAppEnv = (): AppEnvironment => {
  const raw = String(process.env.APP_ENV || process.env.NODE_ENV || 'testing').trim().toLowerCase();
  return raw === 'production' || raw === 'prod' ? 'production' : 'testing';
};

export const getFrontendBaseUrl = (): string => {
  if (process.env.FRONTEND_URL && process.env.FRONTEND_URL.trim()) {
    return process.env.FRONTEND_URL.trim().replace(/\/$/, '');
  }
  return getAppEnv() === 'production' ? PRODUCTION_FRONTEND_URL : TESTING_FRONTEND_URL;
};

export const getAllowedCorsOrigins = (): string[] => {
  const origins = new Set<string>([
    TESTING_FRONTEND_URL,
    PRODUCTION_FRONTEND_URL,
    getFrontendBaseUrl(),
  ]);
  if (process.env.ALLOWED_ORIGINS) {
    process.env.ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean)
      .forEach((o) => origins.add(o));
  }
  return Array.from(origins);
};

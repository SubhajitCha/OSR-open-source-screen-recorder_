import { resolveLegacyRedirectUrl } from '../src/seo/routes';

interface PagesContext {
  request: Request;
  next: () => Promise<Response>;
}

const STATIC_EXT_RE = /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|wasm|json|xml|txt|map)$/i;

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, next } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return next();
  }

  const url = new URL(request.url);
  if (url.pathname.startsWith('/assets/') || STATIC_EXT_RE.test(url.pathname)) {
    return next();
  }

  const redirectTarget = resolveLegacyRedirectUrl(request.url);
  if (redirectTarget) {
    return Response.redirect(redirectTarget, 301);
  }

  return next();
}

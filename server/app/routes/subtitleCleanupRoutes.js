import { SubtitleCleanupService, cleanupError } from '../../domain/subtitle-cleanup/SubtitleCleanupService.js';
import { sendPrivate, verifyIdentity } from './privateMedia.js';

export function registerSubtitleCleanupRoutes(app, service = new SubtitleCleanupService()) {
  const base = '/api/utilities/subtitle-cleanup/jobs';
  app.use(base, (req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  function route(method, suffix, handler) {
    app[method](base + suffix, async (req, res) => {
      try {
        const verify = verifyIdentity(req);
        const actor = await verify();
        await handler(req, res, actor.userId, verify);
      } catch (error) {
        if (res.headersSent) return res.destroy();
        const expired = error.code === 'auth_session_expired';
        const code = expired || error.statusCode ? error.code : 'cleanup_service_unavailable';
        res.status(expired ? 401 : error.statusCode || 500).json({ code, error: code });
      }
    });
  }
  route('post', '', async (req, res, owner, verify) => {
    if (!req.is('video/mp4')) throw cleanupError('cleanup_unsupported_media', 415);
    const job = await service.create(owner, req, req.query.plan, verify);
    res.status(202).json(job);
  });
  route('post', '/:id/confirm', (req, res, owner, verify) =>
    res.status(202).json(service.confirm(owner, req.params.id, req.body, verify)));
  route('get', '/:id', (req, res, owner) => res.json(service.status(owner, req.params.id)));
  route('delete', '/:id', (req, res, owner) => res.json(service.cancel(owner, req.params.id)));
  route('get', '/:id/output', (req, res, owner) => sendPrivate(req, res, {
    path: service.output(owner, req.params.id), type: 'video/mp4',
    filename: req.query.download === '1' ? 'subtitle-cleaned.mp4' : undefined,
  }));
}

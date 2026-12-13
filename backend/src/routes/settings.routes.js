// settings.routes.js – cấu hình công khai, banner, lời khen, bản tin + admin settings/banner.
// Public: GET /settings/public, /banners, /testimonials; POST /newsletter.
// Admin: GET/PUT /admin/settings (settings.manage); CRUD /admin/banners* (marketing.manage).
import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/rbac.js';
import { asyncHandler } from '../utils/httpError.js';
import {
  getPublicSettings,
  adminGetSettings,
  adminSaveSettings,
  listPublicBanners,
  adminListBanners,
  adminSaveBanner,
  adminToggleBanner,
  adminDeleteBanner,
  listTestimonials,
  subscribeNewsletter,
} from '../services/settingsService.js';
import { recordAudit } from '../utils/audit.js';

/* ---------- Router công khai ---------- */
export const settingsPublicRouter = Router();

settingsPublicRouter.get('/settings/public', asyncHandler(async (req, res) => {
  res.json(await getPublicSettings());
}));

// Alias chuẩn hoá theo tài liệu thiết kế (/api/public/settings)
settingsPublicRouter.get('/public/settings', asyncHandler(async (req, res) => {
  res.json(await getPublicSettings());
}));

settingsPublicRouter.get('/banners', asyncHandler(async (req, res) => {
  res.json(await listPublicBanners());
}));

settingsPublicRouter.get('/testimonials', asyncHandler(async (req, res) => {
  res.json(await listTestimonials());
}));

settingsPublicRouter.post('/newsletter', asyncHandler(async (req, res) => {
  res.json(await subscribeNewsletter(req.body?.email));
}));

/* ---------- Router admin ---------- */
export const settingsAdminRouter = Router();

settingsAdminRouter.get('/settings',
  requireAuth, requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    res.json(await adminGetSettings());
  }),
);

settingsAdminRouter.put('/settings',
  requireAuth, requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const saved = await adminSaveSettings(req.body);
    recordAudit({
      userId: req.user.id, action: 'settings.update', targetType: 'settings', targetId: 'store',
      detail: {
        bankId: saved.bank?.bankId,
        baseFee: saved.shipping?.baseFee,
        maxCustomCakesPerDay: saved.maxCustomCakesPerDay,
        showOutOfStock: saved.showOutOfStock,
      },
    }, req);
    res.json(saved);
  }),
);

settingsAdminRouter.get('/banners',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    res.json(await adminListBanners());
  }),
);

settingsAdminRouter.post('/banners',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    const banner = await adminSaveBanner(req.body);
    await recordAudit({
      userId: req.user.id, action: 'banner.create', targetType: 'banner', targetId: banner.id,
      detail: { title: banner.title, link: banner.link, order: banner.order, isActive: banner.isActive },
    }, req);
    res.status(201).json(banner);
  }),
);

settingsAdminRouter.put('/banners/:id',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    const banner = await adminSaveBanner({ ...req.body, id: req.params.id });
    await recordAudit({
      userId: req.user.id, action: 'banner.update', targetType: 'banner', targetId: banner.id,
      detail: { title: banner.title, link: banner.link, order: banner.order, isActive: banner.isActive },
    }, req);
    res.json(banner);
  }),
);

settingsAdminRouter.patch('/banners/:id/toggle',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    const banner = await adminToggleBanner(req.params.id);
    await recordAudit({
      userId: req.user.id, action: 'banner.toggle', targetType: 'banner', targetId: banner.id,
      detail: { isActive: banner.isActive },
    }, req);
    res.json(banner);
  }),
);

settingsAdminRouter.delete('/banners/:id',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    await adminDeleteBanner(req.params.id);
    await recordAudit({
      userId: req.user.id, action: 'banner.delete', targetType: 'banner', targetId: req.params.id,
    }, req);
    res.status(204).send();
  }),
);

import { Router } from 'express';
import type { LaunchController } from '../controllers/launch.controller';

export function createLaunchesRouter(controller: LaunchController) {
  const router = Router();

  // As rotas fixas vêm antes de /:id para "upcoming" não ser lido como id.
  router.get('/upcoming', controller.listUpcoming);
  router.get('/past', controller.listPast);
  router.get('/:id', controller.getById);

  return router;
}

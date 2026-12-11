import type { Request, Response } from 'express';
import { z } from 'zod';
import type { LaunchListType, LaunchService } from '../services/launch.service';
import { MAX_PAGE } from '../services/launch.service';

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
});

const idParamsSchema = z.object({
  id: z.uuid(),
});

export class LaunchController {
  constructor(private readonly service: LaunchService) {}

  listUpcoming = (req: Request, res: Response) => this.list('upcoming', req, res);

  listPast = (req: Request, res: Response) => this.list('past', req, res);

  getById = async (req: Request, res: Response) => {
    const { id } = idParamsSchema.parse(req.params);
    const launch = await this.service.getById(id);

    res.json({ data: launch });
  };

  private async list(type: LaunchListType, req: Request, res: Response) {
    const { page } = listQuerySchema.parse(req.query);
    const result = await this.service.list(type, page);

    res.json(result);
  }
}

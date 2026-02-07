import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { RelatedService } from './related.service';
import { RelatedRequest, RelatedResponse } from './related.dto';

@Controller('related')
export class RelatedController {
  constructor(private readonly relatedService: RelatedService) {}

  @Post()
  findRelated(@Body() body: RelatedRequest): RelatedResponse {
    if (!body || typeof body.query !== 'string') {
      throw new BadRequestException('query is required');
    }

    if (!Array.isArray(body.pages) || body.pages.length === 0) {
      throw new BadRequestException('pages is required');
    }

    const matches = this.relatedService.findRelated(body);
    return { matches };
  }
}

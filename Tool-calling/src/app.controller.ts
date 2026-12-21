import { Controller, Get, Redirect } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from './auth/decorators/public.decorator';

@ApiExcludeController()
@Controller()
export class AppController {
  @Public()
  @Get()
  @Redirect()
  home(): { url: string } {
    return { url: '/docs' };
  }
}

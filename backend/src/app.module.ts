import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { RelatedModule } from './related/related.module';

@Module({
  imports: [RelatedModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

import { Global, Module } from '@nestjs/common';
import { OpenFdaProvider } from './providers/openfda.provider';
import { WhoIcdProvider } from './providers/who-icd.provider';

@Global()
@Module({
  providers: [WhoIcdProvider, OpenFdaProvider],
  exports: [WhoIcdProvider, OpenFdaProvider],
})
export class MedicalKnowledgeModule {}

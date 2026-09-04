import { BadRequestException, Injectable } from '@nestjs/common';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

@Injectable()
export class PhoneService {
  /**
   * Normalise un (indicatif, numéro local) en format E.164 international.
   * Throw 400 si invalide.
   */
  normalizeE164(phoneCountryCode: string, phone: string, isoCountry?: string): string {
    const raw = `${phoneCountryCode}${phone}`;
    const parsed = parsePhoneNumberFromString(raw, isoCountry as any);
    if (!parsed || !parsed.isValid()) {
      throw new BadRequestException({
        code: 'invalid_phone',
        message: 'Numéro de téléphone invalide.',
      });
    }
    return parsed.number; // ex: '+22912345678'
  }

  /**
   * Vérifie qu'une chaîne donnée est un E.164 valide.
   */
  isValidE164(value: string): boolean {
    const parsed = parsePhoneNumberFromString(value);
    return !!parsed && parsed.isValid();
  }
}

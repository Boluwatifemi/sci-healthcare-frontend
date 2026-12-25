import type { Provider } from './api';

export type ClinicMapAvailability = 'all' | 'available' | 'unavailable';

export function hasAvailableServices(provider: Provider): boolean {
  return provider.services.some((service) => service.active !== false);
}

export function filterMapClinics(
  providers: Provider[],
  filters: {
    query: string;
    serviceCode: string;
    availability: ClinicMapAvailability;
  },
): Provider[] {
  const query = filters.query.trim().toLocaleLowerCase();
  return providers.filter((provider) => {
    const activeServices = provider.services.filter(
      (service) => service.active !== false,
    );
    if (
      query &&
      ![
        provider.name,
        provider.country,
        ...provider.services.map((service) => service.label),
      ].some((value) => value.toLocaleLowerCase().includes(query))
    ) {
      return false;
    }
    if (
      filters.serviceCode &&
      !activeServices.some(
        (service) => String(service.code) === filters.serviceCode,
      )
    ) {
      return false;
    }
    if (filters.availability === 'available' && activeServices.length === 0)
      return false;
    if (filters.availability === 'unavailable' && activeServices.length > 0)
      return false;
    return true;
  });
}

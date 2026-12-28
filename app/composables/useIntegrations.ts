/** The services of Settings > Integrations, shared by their list and the page of each one. */
export const useIntegrations = () => useFetch<Integrations>('/api/integrations', { key: 'integrations' });

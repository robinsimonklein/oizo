/** What the application does by itself, followed live. */
export const useJobs = () => {
  const { data, error, refresh } = useFetch<JobsState>('/api/jobs', { key: 'jobs', server: false });
  // The identification queue moves with the visits.
  useEvents(['jobs', 'visits'], () => refresh());
  return { state: data, error, refresh };
};

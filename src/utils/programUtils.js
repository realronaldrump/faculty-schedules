export const normalizeProgramName = (name) => {
  if (typeof name !== 'string') return '';
  return name.replace(/\s+/g, ' ').trim();
};

export const getProgramNameKey = (name) =>
  normalizeProgramName(name).toLowerCase();

// The roster shown in a program card can exclude adjuncts and inactive
// people. This is an early warning only. The server rechecks before deleting.
export const programHasAssignments = (program, people = []) => {
  if (!program?.id) return true;
  if (program.directors?.length || program.updId || program.updIds?.length ||
      program.gpdId || program.gpdIds?.length) return true;
  return people.some((person) =>
    person?.programId === program.id ||
    (Array.isArray(person?.programIds) && person.programIds.includes(program.id)),
  );
};

export const isReservedProgramName = (name) =>
  getProgramNameKey(name) === 'unassigned';

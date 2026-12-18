/**
 * Builds `movies.people_text`, the searchable copy of a movie's credits: director names first,
 * then cast names in billing order. The movies repository, the seeder and the test factories all
 * call this, so search behaves the same for every row whoever wrote it.
 */
export function buildPeopleText(directorNames: readonly string[], castNames: readonly string[]) {
  return [...directorNames, ...castNames].join(' ');
}

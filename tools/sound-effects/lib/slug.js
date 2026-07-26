/** Turns a prompt into a filesystem-friendly download name. */
export function slugify(prompt, max = 48) {
  const slug = prompt
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return slug || 'sound-effect';
}

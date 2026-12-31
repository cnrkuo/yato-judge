/** Normalises a tag for storage: trims it, collapses inner whitespace to one space and lowercases it. */
export const normalizeTag = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

export const TAG_MAX_LENGTH = 40;
export const TAGS_PER_PROBLEM = 20;

/** Sorted distinct tags, so a problem's list reads the same however it was typed. */
export const distinctTags = (tags: string[]) => [...new Set(tags)].sort();

/** Normalised, sorted tags from a comma-separated list, without empties or repeats. */
export const splitTags = (text: string): string[] => distinctTags(text.split(',').map(normalizeTag).filter(Boolean));

import { describe, expect, it } from 'vitest';
import { familyOf, LANGUAGE_FAMILIES, LANGUAGES, Language, languageName, VARIANT_NAME, variantsOf } from './enums.js';
import { accepts, LanguageFamilySchema } from './schemas.js';

describe('language catalog', () => {
  it('LANGUAGE_FAMILIES_InDisplayOrder_ListsTheCatalog', () => {
    expect(LANGUAGE_FAMILIES.map((f) => [f.name, f.variants.map((v) => VARIANT_NAME[v])])).toEqual([
      ['C++', ['C++17 (GCC)', 'C++17 (Clang, libc++)', 'C++23 (GCC)', 'C++23 (Clang, libc++)']],
      ['C', ['GCC', 'Clang']],
      ['Java', ['OpenJDK 21', 'OpenJDK 25']],
      ['Python', ['CPython', 'PyPy3']],
    ]);
  });

  it('LANGUAGE_FAMILIES_EveryVariant_BelongsToExactlyOneLanguage', () => {
    expect([...LANGUAGES].sort()).toEqual(Object.values(Language).sort());
  });

  it('languageName_ForEachVariant_GivesItsFullName', () => {
    expect(LANGUAGES.map(languageName)).toEqual([
      'C++17 (GCC)',
      'C++17 (Clang, libc++)',
      'C++23 (GCC)',
      'C++23 (Clang, libc++)',
      'C (GCC)',
      'C (Clang)',
      'Java (OpenJDK 21)',
      'Java (OpenJDK 25)',
      'Python (CPython)',
      'Python (PyPy3)',
    ]);
  });

  it.each([
    ['clang-cpp23', 'cpp'],
    ['clang-c', 'c'],
    ['java25', 'java'],
    ['pypy3', 'python'],
  ] as const)('familyOf_Variant%s_IsLanguage%s', (variant, family) => {
    expect(familyOf(variant)).toBe(family);
  });

  it('variantsOf_LanguagesInAnyOrder_ListsTheirVariantsInCatalogOrder', () => {
    expect(variantsOf(['python', 'c'])).toEqual(['c', 'clang-c', 'py3', 'pypy3']);
  });

  it('LanguageFamilySchema_VariantId_IsRejected', () => {
    expect([accepts(LanguageFamilySchema, 'python'), accepts(LanguageFamilySchema, 'py3')]).toEqual([true, false]);
  });
});

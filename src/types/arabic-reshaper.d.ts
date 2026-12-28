declare module 'arabic-reshaper' {
  const arabicReshaper: {
    convertArabic(input: string): string;
    convertArabicBack?(input: string): string;
  };
  export default arabicReshaper;
}

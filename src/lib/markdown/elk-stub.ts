/**
 * Stands in for the ELK layout engine (about 1.5 MB) that Mermaid loads only for
 * diagrams that ask for `layout: elk`. Those diagrams fail and keep their source.
 */
export default class ELK {
  constructor() {
    throw new Error('The ELK layout is not included in this build');
  }
}

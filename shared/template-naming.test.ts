import { describe, expect, it } from 'vitest'
import {
    fromTemplateName,
    isTemplateName,
    TEMPLATE_EXTENSIONS,
    templateDisplayName,
    toTemplateName,
} from './template-naming'

const { docx } = TEMPLATE_EXTENSIONS

describe('the names of templates', () => {
    it('knows a template by the end of its name, in any case', () => {
        expect(isTemplateName('Report.TMPL.DOCX', docx)).toBe(true)
        expect(isTemplateName('report.tmpl.docx.bak', docx)).toBe(false)
        expect(isTemplateName('report.docx', docx)).toBe(false)
    })

    it('makes the name of a template one time only', () => {
        expect(toTemplateName(' Report.docx ', docx)).toBe('Report.tmpl.docx')
        expect(toTemplateName('Report', docx)).toBe('Report.tmpl.docx')
        expect(toTemplateName('Report.tmpl.docx', docx)).toBe('Report.tmpl.docx')
    })

    it('gives back the name of a document, and the label of a template', () => {
        expect(fromTemplateName('Report.tmpl.docx', docx)).toBe('Report.docx')
        expect(fromTemplateName('Report.docx', docx)).toBe('Report.docx')
        expect(templateDisplayName('Report.tmpl.docx', docx)).toBe('Report')
        expect(templateDisplayName('notes.txt', docx)).toBe('notes.txt')
    })

    it('takes the extension of any package', () => {
        expect(toTemplateName('letter.stub', '.tmpl.stub')).toBe('letter.tmpl.stub')
        expect(fromTemplateName('letter.tmpl.stub', '.tmpl.stub')).toBe('letter.stub')
    })
})

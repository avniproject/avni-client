// avni-client#2285: the organisation's Consent form for a subject type, found the way the registration form is.
//
// Run: npx jest --selectProjects unit --testPathPattern FormMappingServiceConsentTest

jest.mock("../../src/framework/bean/Service", () => () => (target) => target);

import FormMappingService from "../../src/service/FormMappingService";

const subjectType = {uuid: "st-1"};
const build = (row) => {
    const service = new FormMappingService(null, null);
    service.findAllByCriteria = jest.fn(() => (Array.isArray(row) ? row : (row === undefined ? [] : [row])));
    return service;
};

describe("FormMappingService.findConsentForm", () => {
    it("returns the Consent form mapped to the subject type", () => {
        const form = {uuid: "f-1", voided: false};
        const service = build({form});
        expect(service.findConsentForm(subjectType)).toBe(form);
        const criteria = service.findAllByCriteria.mock.calls[0][0];
        expect(criteria).toContain('form.formType = "Consent"');
        expect(criteria).toContain('subjectType.uuid = "st-1"');
        expect(criteria).toContain("voided = false");
    });

    it("is null when no Consent form is mapped, or the form is voided", () => {
        expect(build(undefined).findConsentForm(subjectType)).toBeNull();
        expect(build({form: {uuid: "f-1", voided: true}}).findConsentForm(subjectType)).toBeNull();
        expect(build({form: null}).findConsentForm(subjectType)).toBeNull();
    });

    it("takes the first when more than one mapping is on the phone", () => {
        const form = {uuid: "f-1", voided: false};
        expect(build([{form}, {form: {uuid: "f-2"}}]).findConsentForm(subjectType)).toBe(form);
    });
});

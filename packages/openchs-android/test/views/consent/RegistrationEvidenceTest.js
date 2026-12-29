/**
 * avni-client#2285: leaving a registration that carries a consent, before anything keeps that consent (no draft, no
 * saved person), deletes the consent's photos and recordings.
 *
 * Run: npx jest --selectProjects unit --testPathPattern RegistrationEvidenceTest
 */
import fs from "fs";
import path from "path";
import {discardConsentEvidenceIfUnkept} from "../../../src/views/consent/RegistrationEvidence";
import DraftSubjectService from "../../../src/service/draft/DraftSubjectService";
import IndividualService from "../../../src/service/IndividualService";

const answers = [{concept: {uuid: "c"}}];
const viewWith = ({draft = null, saved = null, consentDraft = {observations: answers}} = {}) => {
    const consentService = {discardUnsavedEvidence: jest.fn()};
    const services = new Map([
        ["consentService", consentService],
        [DraftSubjectService, {findByUUID: () => draft}],
        [IndividualService, {findByUUID: () => saved}],
    ]);
    return {consentService, context: {getService: (k) => services.get(k)}, state: {consentDraft}};
};

describe("leaving a registration with a consent", () => {
    it("deletes the consent's files when nothing keeps them", () => {
        const view = viewWith();
        discardConsentEvidenceIfUnkept(view, {uuid: "p-1"});
        expect(view.consentService.discardUnsavedEvidence).toHaveBeenCalledWith(answers);
    });

    it("keeps them when a draft or the saved person points at them", () => {
        [viewWith({draft: {uuid: "p-1"}}), viewWith({saved: {uuid: "p-1"}})].forEach((view) => {
            discardConsentEvidenceIfUnkept(view, {uuid: "p-1"});
            expect(view.consentService.discardUnsavedEvidence).not.toHaveBeenCalled();
        });
    });

    it("takes the consent from the caller when the view does not hold it, as the summary does", () => {
        const view = viewWith({consentDraft: null});
        discardConsentEvidenceIfUnkept(view, {uuid: "p-1"}, {observations: answers});
        expect(view.consentService.discardUnsavedEvidence).toHaveBeenCalledWith(answers);
    });

    it("does nothing without a consent", () => {
        const view = viewWith({consentDraft: null});
        discardConsentEvidenceIfUnkept(view, {uuid: "p-1"});
        expect(view.consentService.discardUnsavedEvidence).not.toHaveBeenCalled();
    });

    it("hardware back on the registration's first page asks first, and leaving calls it", () => {
        const read = (file) => fs.readFileSync(path.join(__dirname, "../../../src/views", file), "utf8");
        ["individual/PersonRegisterView.js", "subject/SubjectRegisterView.js"].forEach((file) => {
            const source = read(file);
            expect(source).toMatch(/onHardwareBackPress\(\) \{\n\s+this\.onAppHeaderBack\(this\.state\.saveDrafts\);\n\s+return true;/);
            expect(source).toMatch(/onAppHeaderBack\(saveDraftOn\) \{\n\s+const onYesPress = \(\) => \{[\s\S]*?discardConsentEvidenceIfUnkept\(this, this\.state\.\w+\);[\s\S]*?\};/);
        });
    });

    it("every way back out of a registration calls it", () => {
        const read = (file) => fs.readFileSync(path.join(__dirname, "../../../src/views", file), "utf8");
        ["individual/PersonRegisterView.js", "individual/PersonRegisterFormView.js", "subject/SubjectRegisterView.js", "subject/SubjectRegisterFormView.js"]
            .forEach((file) => expect([file, read(file).match(/discardConsentEvidenceIfUnkept\(this/g) || []]).toEqual([file, expect.arrayContaining([expect.anything()])]));
    });

    it("Home on each registration page calls it before going home", () => {
        const read = (file) => fs.readFileSync(path.join(__dirname, "../../../src/views", file), "utf8");
        ["individual/PersonRegisterView.js", "individual/PersonRegisterFormView.js", "subject/SubjectRegisterView.js", "subject/SubjectRegisterFormView.js", "conclusion/SystemRecommendationView.js"]
            .forEach((file) => expect([file, /<AppHeader(?:(?!\/>)[\s\S])*beforeHome=\{\(\) => (discardConsentEvidenceIfUnkept\(this|this\.discardUnkeptConsent\(\))/.test(read(file))]).toEqual([file, true]));
    });
});

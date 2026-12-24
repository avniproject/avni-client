jest.mock("../../../src/framework/bean/Service", () => () => (target) => target);
jest.mock("../../../src/views/common/AlertMessage", () => ({AlertMessage: jest.fn()}));

import I18n from "i18n-js";
import IndividualRelationshipTypeService from "../../../src/service/relationship/IndividualRelationshipTypeService";
import IndividualRelationGenderMappingService from "../../../src/service/relationship/IndividualRelationGenderMappingService";
import MessageService from "../../../src/service/MessageService";
import {AlertMessage} from "../../../src/views/common/AlertMessage";
import messages from "../../../config/beforeSyncMessages.en.json";

const father = {uuid: "father", name: "father"};
const son = {uuid: "son", name: "son"};
const fatherSon = {uuid: "father-son", individualAIsToBRelation: father, individualBIsToARelation: son};

const serviceWith = (relationshipTypes) => {
    I18n.translations = {en: messages};
    I18n.locale = "en";
    const t = (key, params) => I18n.t(key, {...params, defaultValue: key});
    const services = new Map([
        [MessageService, {getI18n: () => ({t})}],
        [IndividualRelationGenderMappingService, {getRelationsForGender: () => [father]}],
    ]);
    const results = Object.assign([...relationshipTypes], {filtered: () => results});
    const getRepositoryFactory = () => ({getRepository: () => ({findAll: () => results})});
    const service = new IndividualRelationshipTypeService({}, {getService: (k) => services.get(k), getRepositoryFactory});
    return service;
};
const head = (gender) => ({nameString: "Ravi Kumar", gender});
const male = {uuid: "male", name: "Male"};

describe("Finding the relationship type for a new relative", () => {
    beforeEach(() => AlertMessage.mockClear());

    it("returns the only match without an alert", () => {
        expect(serviceWith([fatherSon]).getRelationshipType({individual: head(male), relation: son})).toBe(fatherSon);
        expect(AlertMessage).not.toHaveBeenCalled();
    });

    [
        ["the relation is not set up", [], male, "relationNotSetUp"],
        ["the relation is set up more than once", [fatherSon, {...fatherSon, uuid: "copy"}], male, "relationSetUpMoreThanOnce"],
        ["the person has no gender", [fatherSon], null, "relativeHasNoGender"],
    ].forEach(([name, types, gender, key]) => {
        it(`tells the user in plain words when ${name}`, () => {
            const expected = messages[key].split("{{name}}").join("Ravi Kumar").replace("{{relation}}", "son").replace("{{gender}}", "Male");
            let error;
            try {
                serviceWith(types).getRelationshipType({individual: head(gender), relation: son});
            } catch (e) {
                error = e;
            }
            expect(error.userAlerted).toBe(true);
            // The error is logged and reported, so it carries no name.
            expect(error.message).toBe(key);
            expect(AlertMessage.mock.calls).toEqual([["Not saved", expected]]);
        });
    });
});

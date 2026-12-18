import {assert} from "chai";
import {JSONStringify} from "../../../src/utility/JsonStringify";

it('should stringify', function () {
        assert.equal(JSONStringify(undefined), undefined);
        assert.equal(JSONStringify(null), undefined);
        assert.equal("{}", JSONStringify({}));
        const obj = {
            name: "Sid",
            age: 29,
            engineer: true,
            expertise: ['html', 'css', 'react'],
            address: {
                city: 'New york',
                state: 'NY'
            }
        };
        assert.equal(JSONStringify(obj), JSON.stringify(obj));

        assert.equal(JSONStringify({a: [{b: [{c: 1}]}]}, 6), `{"a":[{"b":[{"c":1}]}]}`);
        assert.equal(JSONStringify({a: [1, 2, 3, 4, 5, 6]}, 4, 3), `{"a":[1,2,3,...]}`);

        const selfReferencing = {
            name: "Sid",
            friends: []
        };
        selfReferencing.friends.push(selfReferencing);
        selfReferencing["me"] = selfReferencing;
        assert.equal(JSONStringify(selfReferencing, 4), `{"name":"Sid","friends":[<object_repeated>],"me":<object_repeated>}`);
    }
);

it('should redact sensitive keys', function () {
    assert.equal(JSONStringify({userId: "u", password: "secret"}), `{"userId":"u","password":"<redacted>"}`);
    // covers camelCase, snake_case and plural token-shaped keys, case-insensitively
    assert.equal(JSONStringify({accessToken: "a", refresh_token: "r"}), `{"accessToken":"<redacted>","refresh_token":"<redacted>"}`);
    assert.equal(JSONStringify({tokens: "t", jwtToken: "j"}), `{"tokens":"<redacted>","jwtToken":"<redacted>"}`);
    // nested slices are redacted too
    assert.equal(JSONStringify({login: {userId: "u", password: "secret"}}), `{"login":{"userId":"u","password":"<redacted>"}}`);
    // only string values are redacted, so non-secret flags like showPassword stay visible
    assert.equal(JSONStringify({showPassword: true, password: "secret"}), `{"showPassword":true,"password":"<redacted>"}`);
});

it('should redact a patient\'s ABHA number and address under any key that names ABHA', function () {
    assert.equal(JSONStringify({subjectUUID: "s-1", abhaNumber: "91-1234-5678-9012", abhaAddress: "asha@abdm"}),
        `{"subjectUUID":"s-1","abhaNumber":"<redacted>","abhaAddress":"<redacted>"}`);
    assert.equal(JSONStringify({ABHA_NUMBER: "91123456789012"}), `{"ABHA_NUMBER":"<redacted>"}`);
    // a flag that only names ABHA is not a secret
    assert.equal(JSONStringify({abhaShowOptions: true}), `{"abhaShowOptions":true}`);
});

it('should redact an Aadhaar number carried as abhaPrefill.identifier, and its type', function () {
    assert.equal(JSONStringify({abhaPrefill: {identifier: "234123412346", identifierType: "aadhaar_number"}}),
        `{"abhaPrefill":{"identifier":"<redacted>","identifierType":"<redacted>"}}`);
});

it('should leave keys that only contain "abha" or "identifier" readable, as other organisations log them', function () {
    assert.equal(JSONStringify({gramSabha: "Nandagudi", identifierSource: "src-1", identifier: "ANC-0042"}),
        `{"gramSabha":"Nandagudi","identifierSource":"src-1","identifier":"ANC-0042"}`);
});

it('should mask everything in the parameters Create ABHA is navigated with, as the navigation log prints them (depth 2)', function () {
    const params = {
        session: {accessToken: "jwt", hipId: "hip-1", environment: "sandbox"},
        method: "login_or_create_abha",
        abhaPrefill: {identifier: "234123412346", identifierType: "aadhaar_number"},
        onProfile: () => {},
        onSkip: () => {}
    };
    const logged = JSONStringify(params, 2);
    assert.equal(logged.includes("234123412346"), false);
    assert.equal(logged.includes("aadhaar_number"), false);
    assert.equal(logged.includes("jwt"), false);
    assert.equal(logged.includes(`"abhaPrefill":{"identifier":"<redacted>","identifierType":"<redacted>"}`), true);
});

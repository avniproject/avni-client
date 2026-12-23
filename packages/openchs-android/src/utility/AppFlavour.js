import DeviceInfo from 'react-native-device-info';

const TANUH_APPLICATION_ID = 'org.tanuh.openchsclient';

export default class AppFlavour {
    static isTanuh() {
        return DeviceInfo.getBundleId() === TANUH_APPLICATION_ID;
    }
}

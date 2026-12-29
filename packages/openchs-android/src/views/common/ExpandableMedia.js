import PropTypes from 'prop-types';
import React, {Fragment} from 'react';
import ExpandableVideo from "./ExpandableVideo";
import ExpandableImage, {FULL_WIDTH_IMAGE_HEIGHT} from "./ExpandableImage";
import AbstractFormElement from "../form/formElement/AbstractFormElement";
import MediaService from "../../service/MediaService";
import General from "../../utility/General";
import {StyleSheet, TouchableNativeFeedback, View} from "react-native";
import Colors from "../primitives/Colors";
import ExpandableAudio from "./ExpandableAudio";
import ExpandableFile from "./ExpandableFile";
import AvniIcon from './AvniIcon';
import _ from "lodash";

export default class ExpandableMedia extends AbstractFormElement {
    static propTypes = {
        source: PropTypes.string,
        type: PropTypes.string,
        relatedMediaURIs: PropTypes.array,
        fullWidth: PropTypes.bool
    };

    constructor(props, context) {
        super(props, context);
        this.mediaService = context.getService(MediaService);
        this.state = {};

    }

    async UNSAFE_componentWillMount() {
        await this.mediaService.exists(this.mediaUriInDevice).then(async (exists) => {
            if (exists) {
                await this.downloadDependentURIs();
            }
        });
        super.UNSAFE_componentWillMount();
    }

    downloadDependentURIs() {
        const allMediaAbsolutePath = [];
        if (this.props.relatedMediaURIs) {
            _.forEach(this.props.relatedMediaURIs, mediaURI => {
                const path = this.mediaService.getAbsolutePath(mediaURI, this.props.type);
                allMediaAbsolutePath.push(path);
                this.mediaService.exists(path).then((exists) => {
                    if (!exists) {
                        return this.downloadFrom(mediaURI, path);
                    }
                });
            });
            this.setState(state => ({...state, allMediaAbsolutePath}))
        }
    }

    async downloadFrom(source, path) {
        if (await this.mediaService.fetchFromClinicHub(source, this.props.type)) return;
        return this.mediaService.downloadMedia(source, path);
    }

    get mediaUriInDevice() {
        return this.props.source && this.mediaService.getAbsolutePath(this.props.source, this.props.type);
    }

    get fileName() {
        return this.props.source && this.mediaService.getFileName(this.props.source);
    }

    componentDidMount() {
        this.setState({mounted: true});
        this.mediaService.exists(this.mediaUriInDevice).then((exists) => {
            /*https://reactjs.org/blog/2015/12/16/ismounted-antipattern.html*/
            if (!this.state.mounted) return;
            this.setState((state) => ({
                ...state, exists
            }));
            if (!exists) this.fetchFromClinicHub();
        });
    }

    async fetchFromClinicHub() {
        if (await this.mediaService.fetchFromClinicHub(this.props.source, this.props.type) && this.state.mounted) {
            this._postDownload();
            await this.downloadDependentURIs();
        }
    }

    componentWillUnmount() {
        this.setState({mounted: false});
    }

    _preDownload = (cb) => {
        this.setState((state) => ({...state, downloading: true}), cb);
    };

    _postDownload = () => {
        this.setState((state) => ({
            ...state,
            exists: true,
            downloading: false
        }));
    };

    _errDownload = (err) => {
        General.logDebug('ExpandableMedia', `${err}`);
    };

    download() {
        this._preDownload(() => {
            this.mediaService.exists(this.mediaUriInDevice).then((exists) => {
                if (!exists) {
                    return this.downloadFrom(this.props.source, this.mediaUriInDevice);
                }
            }).then(this._postDownload, this._errDownload);
        });
    }


    showDownloadIcon() {
        // Only offer the download affordance once the async exists() probe has CONFIRMED the file
        // is absent (state.exists === false). While the probe is unresolved (undefined) we render
        // the media optimistically instead — see showExpandableMedia.
        if (this.state.exists === false) {
            // Reserves the same footprint the image will occupy once downloaded (see
            // ExpandableImage's fullWidth sizing), so the surrounding layout (badges, row
            // height) doesn't jump when the download completes.
            const placeholderStyle = this.props.fullWidth
                ? styles.fullWidthPlaceholder
                : styles.placeholder;
            return <View style={placeholderStyle}>
                <TouchableNativeFeedback onPress={() => this.download()} disabled={this.state.downloading}>
                    <View style={styles.placeholderTouchable}>
                        <AvniIcon name={this.state.downloading ? 'loading' : 'download'} style={styles.icon} type='MaterialCommunityIcons'/>
                    </View>
                </TouchableNativeFeedback>
            </View>
        }
    }

    getMediaComponentByType(type) {
        switch (type) {
            case 'Video' :
                return ExpandableVideo;
            case 'Image' :
            case 'ImageV2':
            case 'Profile-Pics' :
                return ExpandableImage;
            case 'Audio' :
                return ExpandableAudio;
            case 'File'  :
                return ExpandableFile;
        }
    }

    showExpandableMedia() {
        // Render unless the probe has CONFIRMED the file is missing. exists === undefined (probe
        // not yet resolved) renders optimistically: a present local file (e.g. a just-captured
        // image) paints on the first frame and stays stable across re-renders/remounts — fixing
        // the "read-only image blank on first view, appears after navigating back" flicker. For a
        // genuinely-absent file the probe resolves false and showDownloadIcon takes over.
        if (this.props.source && this.state.exists !== false) {
            const MediaComponent = this.getMediaComponentByType(this.props.type);
            return <MediaComponent source={this.mediaUriInDevice} fileName={this.fileName}
                                    allMediaAbsolutePath={this.state.allMediaAbsolutePath}
                                    fullWidth={this.props.fullWidth}/>;
        }
    }

    render() {
        return (
            <Fragment>
                {this.showDownloadIcon()}
                {this.showExpandableMedia()}
            </Fragment>
        );
    }

}


const styles = StyleSheet.create({
    icon: {
        color: Colors.ActionButtonColor,
        opacity: 0.8,
        fontSize: 36,
    },
    fullWidthPlaceholder: {
        width: '100%',
        height: FULL_WIDTH_IMAGE_HEIGHT,
        backgroundColor: '#f5f5f5',
    },
    placeholder: {
        height: 36,
        width: 36,
    },
    placeholderTouchable: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    }
});

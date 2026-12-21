import { EditorTools, PublishSettings, ConfirmPublish } from '../../../StudioEditor'
import { StudioCoverField } from '../../../StudioCoverField'
import { WritingStatus as WritingStatus_35a1b3bc47a6e2f7798a1662b4640f97 } from '../../../WritingStatus'
import { ReadingControls as ReadingControls_ae32eb65c541fb430f2edbabbab5ac3e } from '../../../ReadingControls'
import { RscEntryLexicalCell as RscEntryLexicalCell_44fe37237e0ebf4470c9990d8cb7b07e } from '@payloadcms/richtext-lexical/rsc'
import { RscEntryLexicalField as RscEntryLexicalField_44fe37237e0ebf4470c9990d8cb7b07e } from '@payloadcms/richtext-lexical/rsc'
import { LexicalDiffComponent as LexicalDiffComponent_44fe37237e0ebf4470c9990d8cb7b07e } from '@payloadcms/richtext-lexical/rsc'
import { PhotoBatchClient as PhotoBatchClient_b9a18f91a0669b5a445ebef5e83995b8 } from '../../../PhotoBatch'
import { UploadFeatureClient as UploadFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { FixedToolbarFeatureClient as FixedToolbarFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { BlocksFeatureClient as BlocksFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { VideoPick as VideoPick_6604636c569b2656df0f03fafafaced4 } from '../../../VideoField'
import { TableFeatureClient as TableFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { LinkFeatureClient as LinkFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { HorizontalRuleFeatureClient as HorizontalRuleFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { IndentFeatureClient as IndentFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { ChecklistFeatureClient as ChecklistFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { UnorderedListFeatureClient as UnorderedListFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { OrderedListFeatureClient as OrderedListFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { BlockquoteFeatureClient as BlockquoteFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { InlineCodeFeatureClient as InlineCodeFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { BoldFeatureClient as BoldFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { ItalicFeatureClient as ItalicFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { HeadingFeatureClient as HeadingFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { ParagraphFeatureClient as ParagraphFeatureClient_e70f5e05f09f93e00b997edb1ef0c864 } from '@payloadcms/richtext-lexical/client'
import { SoundtrackField as SoundtrackField_65ce368bc8a712545857d170037e837e } from '../../../AudioField'
import { Unpublish as Unpublish_35a1b3bc47a6e2f7798a1662b4640f97 } from '../../../WritingStatus'
import { AlbumField as AlbumField_4413a3c205ef2b3224c18084fc99d077 } from '../../../AlbumField'
import { AudioField as AudioField_65ce368bc8a712545857d170037e837e } from '../../../AudioField'
import { VideoField as VideoField_6604636c569b2656df0f03fafafaced4 } from '../../../VideoField'
import { CommentLink as CommentLink_ae32eb65c541fb430f2edbabbab5ac3e } from '../../../ReadingControls'
import { LetterLink as LetterLink_ae32eb65c541fb430f2edbabbab5ac3e } from '../../../ReadingControls'
import { PositionField as PositionField_ef2658a42da775b4f7ac2bec105348f6 } from '../../../TravelField'
import { LinksField as LinksField_ef2658a42da775b4f7ac2bec105348f6 } from '../../../TravelField'
import { DateField as DateField_6b94ee48d211ce7dbf4c941b999de742 } from '../../../MomentField'
import { ReviewField as ReviewField_6b94ee48d211ce7dbf4c941b999de742 } from '../../../MomentField'
import { CollectionCards as CollectionCards_f9c02e79a4aed9a3924487c0cd4cafb1 } from '@payloadcms/next/rsc'

import { StudioList } from '../../../StudioList'
import { StudioDashboard } from '../../../StudioDashboard'
import { StudioActions, StudioAvatar, StudioNav } from '../../../StudioNav'
import { LoginIntro, Mountain } from '../../../StudioIcons'

/** @type import('payload').ImportMap */
export const importMap = {
  "./StudioNav#StudioNav": StudioNav,
  "./StudioNav#StudioAvatar": StudioAvatar,
  "./StudioNav#StudioActions": StudioActions,
  "./StudioIcons#LoginIntro": LoginIntro,
  "./StudioIcons#Mountain": Mountain,
  "./StudioList#StudioList": StudioList,
  "./StudioDashboard#StudioDashboard": StudioDashboard,
  "./StudioEditor#EditorTools": EditorTools,
  "./StudioEditor#PublishSettings": PublishSettings,
  "./StudioEditor#ConfirmPublish": ConfirmPublish,
  "./StudioCoverField#StudioCoverField": StudioCoverField,
  "./WritingStatus#WritingStatus": WritingStatus_35a1b3bc47a6e2f7798a1662b4640f97,
  "./ReadingControls#ReadingControls": ReadingControls_ae32eb65c541fb430f2edbabbab5ac3e,
  "@payloadcms/richtext-lexical/rsc#RscEntryLexicalCell": RscEntryLexicalCell_44fe37237e0ebf4470c9990d8cb7b07e,
  "@payloadcms/richtext-lexical/rsc#RscEntryLexicalField": RscEntryLexicalField_44fe37237e0ebf4470c9990d8cb7b07e,
  "@payloadcms/richtext-lexical/rsc#LexicalDiffComponent": LexicalDiffComponent_44fe37237e0ebf4470c9990d8cb7b07e,
  "./PhotoBatch#PhotoBatchClient": PhotoBatchClient_b9a18f91a0669b5a445ebef5e83995b8,
  "@payloadcms/richtext-lexical/client#UploadFeatureClient": UploadFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#FixedToolbarFeatureClient": FixedToolbarFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#BlocksFeatureClient": BlocksFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "./VideoField#VideoPick": VideoPick_6604636c569b2656df0f03fafafaced4,
  "@payloadcms/richtext-lexical/client#TableFeatureClient": TableFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#LinkFeatureClient": LinkFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#HorizontalRuleFeatureClient": HorizontalRuleFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#IndentFeatureClient": IndentFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#ChecklistFeatureClient": ChecklistFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#UnorderedListFeatureClient": UnorderedListFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#OrderedListFeatureClient": OrderedListFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#BlockquoteFeatureClient": BlockquoteFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#InlineCodeFeatureClient": InlineCodeFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#BoldFeatureClient": BoldFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#ItalicFeatureClient": ItalicFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#HeadingFeatureClient": HeadingFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "@payloadcms/richtext-lexical/client#ParagraphFeatureClient": ParagraphFeatureClient_e70f5e05f09f93e00b997edb1ef0c864,
  "./AudioField#SoundtrackField": SoundtrackField_65ce368bc8a712545857d170037e837e,
  "./WritingStatus#Unpublish": Unpublish_35a1b3bc47a6e2f7798a1662b4640f97,
  "./AlbumField#AlbumField": AlbumField_4413a3c205ef2b3224c18084fc99d077,
  "./AudioField#AudioField": AudioField_65ce368bc8a712545857d170037e837e,
  "./VideoField#VideoField": VideoField_6604636c569b2656df0f03fafafaced4,
  "./ReadingControls#CommentLink": CommentLink_ae32eb65c541fb430f2edbabbab5ac3e,
  "./ReadingControls#LetterLink": LetterLink_ae32eb65c541fb430f2edbabbab5ac3e,
  "./TravelField#PositionField": PositionField_ef2658a42da775b4f7ac2bec105348f6,
  "./TravelField#LinksField": LinksField_ef2658a42da775b4f7ac2bec105348f6,
  "./MomentField#DateField": DateField_6b94ee48d211ce7dbf4c941b999de742,
  "./MomentField#ReviewField": ReviewField_6b94ee48d211ce7dbf4c941b999de742,
  "@payloadcms/next/rsc#CollectionCards": CollectionCards_f9c02e79a4aed9a3924487c0cd4cafb1
}

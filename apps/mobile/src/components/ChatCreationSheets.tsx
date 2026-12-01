import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { MobileContactItem } from '../firebase/rnFirebaseAdapters';
import type { LocalChatRow } from '../storage/sqliteRepo';
import { useHalaTheme } from '../theme/halaTheme';
import { HalaSearchIcon } from './HalaIcons';

export type CreationStep = 'menu' | 'new_chat' | 'new_contact' | 'new_group';

interface ChatCreationModalProps {
  visible: boolean;
  initialStep?: CreationStep;
  uid: string;
  senderName: string;
  isRtl: boolean;
  chats: readonly LocalChatRow[];
  onClose: () => void;
  onListContacts: (uid: string) => Promise<MobileContactItem[]>;
  onLookupById: (halaId: string) => Promise<MobileContactItem | null>;
  onSaveContact: (
    uid: string,
    input: { id?: string; name: string; phone?: string }
  ) => Promise<MobileContactItem>;
  onCreateDirectChat: (
    uid: string,
    selfName: string,
    contact: MobileContactItem
  ) => Promise<LocalChatRow>;
  onCreateGroupChat: (
    uid: string,
    selfName: string,
    groupName: string,
    members: MobileContactItem[]
  ) => Promise<LocalChatRow>;
  onOpenChatRow: (chat: LocalChatRow) => void;
  onOpenQrScanner?: () => void;
  onOpenMyQr?: () => void;
}

const DIAL_PREFIXES = ['+966', '+971', '+965', '+92', '+20', '+1', '+44'] as const;

export function ChatCreationModal({
  visible,
  initialStep = 'menu',
  uid,
  senderName,
  isRtl,
  chats,
  onClose,
  onListContacts,
  onLookupById,
  onSaveContact,
  onCreateDirectChat,
  onCreateGroupChat,
  onOpenChatRow,
  onOpenQrScanner,
  onOpenMyQr,
}: ChatCreationModalProps): React.JSX.Element {
  const { palette } = useHalaTheme();

  const [step, setStep] = useState<CreationStep>(initialStep);
  const [contacts, setContacts] = useState<MobileContactItem[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Search / New Chat state
  const [searchQuery, setSearchQuery] = useState('');
  const [lookupPending, setLookupPending] = useState(false);

  // New Contact form state
  const [contactName, setContactName] = useState('');
  const [dialCode, setDialCode] = useState('+966');
  const [contactPhone, setContactPhone] = useState('');
  const [contactHalaId, setContactHalaId] = useState('');
  const [verifiedPeer, setVerifiedPeer] = useState<MobileContactItem | null>(null);
  const [savedSuccessContact, setSavedSuccessContact] = useState<MobileContactItem | null>(null);

  // New Group state
  const [groupName, setGroupName] = useState('');
  const [groupSearch, setGroupSearch] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<MobileContactItem[]>([]);

  const loadDirectory = useCallback(async () => {
    setLoadingContacts(true);
    setErrorMsg(null);
    try {
      const list = await onListContacts(uid);
      setContacts(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load contacts');
    } finally {
      setLoadingContacts(false);
    }
  }, [onListContacts, uid]);

  useEffect(() => {
    if (!visible) {
      setStep('menu');
      setErrorMsg(null);
      setSearchQuery('');
      setContactName('');
      setContactPhone('');
      setContactHalaId('');
      setVerifiedPeer(null);
      setSavedSuccessContact(null);
      setGroupName('');
      setGroupSearch('');
      setSelectedMembers([]);
      return;
    }
    setStep(initialStep);
    void loadDirectory();
  }, [visible, initialStep, loadDirectory]);

  const filteredContacts = useMemo(() => {
    const q = (step === 'new_group' ? groupSearch : searchQuery).trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q)
    );
  }, [contacts, step, searchQuery, groupSearch]);

  const handleOpenContactChat = async (contact: MobileContactItem) => {
    if (busyAction) return;
    if (contact.registered === false && contact.id.startsWith('contact_')) {
      void Share.share({
        message: isRtl
          ? `انضم إليّ في هلا شات! معرف حسابي: ${uid}`
          : `Join me on Hala Chat! My Hala ID: ${uid}`,
      }).catch(() => {});
      return;
    }
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const chatRow = await onCreateDirectChat(uid, senderName, contact);
      onClose();
      onOpenChatRow(chatRow);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open conversation');
    } finally {
      setBusyAction(false);
    }
  };

  const handleLookupFromSearch = async () => {
    const q = searchQuery.trim();
    if (!q || lookupPending) return;
    setLookupPending(true);
    setErrorMsg(null);
    try {
      const found = await onLookupById(q);
      if (found && found.id !== uid) {
        setContacts((prev) => {
          const map = new Map(prev.map((c) => [c.id, c]));
          map.set(found.id, found);
          return Array.from(map.values());
        });
      } else {
        setErrorMsg(
          isRtl
            ? 'لم يتم العثور على مستخدم بهذا المعرف.'
            : 'No Hala user found for that ID.'
        );
      }
    } finally {
      setLookupPending(false);
    }
  };

  const handleVerifyHalaId = async () => {
    const cleanId = contactHalaId.trim();
    if (!cleanId || lookupPending) return;
    setLookupPending(true);
    setErrorMsg(null);
    try {
      const found = await onLookupById(cleanId);
      if (found) {
        setVerifiedPeer(found);
        if (!contactName.trim()) setContactName(found.name);
      } else {
        setVerifiedPeer(null);
        setErrorMsg(isRtl ? 'المعرف غير موجود.' : 'Hala User ID not found.');
      }
    } finally {
      setLookupPending(false);
    }
  };

  const handleSaveNewContact = async () => {
    if (busyAction) return;
    const cleanName = contactName.trim();
    if (!cleanName) {
      setErrorMsg(isRtl ? 'يرجى إدخال اسم جهة الاتصال.' : 'Please enter contact name.');
      return;
    }
    const rawPhone = contactPhone.trim();
    const fullPhone = rawPhone
      ? rawPhone.startsWith('+')
        ? rawPhone
        : `${dialCode}${rawPhone.replace(/^0+/, '')}`
      : '';

    setBusyAction(true);
    setErrorMsg(null);
    try {
      const saved = await onSaveContact(uid, {
        id: contactHalaId.trim() || undefined,
        name: cleanName,
        phone: fullPhone,
      });
      setContacts((prev) => {
        const map = new Map(prev.map((c) => [c.id, c]));
        map.set(saved.id, saved);
        return Array.from(map.values());
      });
      setSavedSuccessContact(saved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save contact');
    } finally {
      setBusyAction(false);
    }
  };

  const toggleGroupMember = (contact: MobileContactItem) => {
    if (contact.registered === false && contact.id.startsWith('contact_')) {
      setErrorMsg(
        isRtl
          ? 'جهة الاتصال هذه غير مسجلة بعد في هلا. أرسل لها دعوة أولاً.'
          : 'This contact has not joined Hala yet. Send an invite first.'
      );
      return;
    }
    setErrorMsg(null);
    setSelectedMembers((prev) => {
      const exists = prev.some((m) => m.id === contact.id);
      return exists ? prev.filter((m) => m.id !== contact.id) : [...prev, contact];
    });
  };

  const handleCreateGroupSubmit = async () => {
    if (busyAction) return;
    if (!groupName.trim()) {
      setErrorMsg(isRtl ? 'يرجى إدخال اسم المجموعة.' : 'Please enter a group name.');
      return;
    }
    if (selectedMembers.length === 0) {
      setErrorMsg(
        isRtl ? 'اختر عضواً واحداً على الأقل.' : 'Please select at least 1 member.'
      );
      return;
    }
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const groupRow = await onCreateGroupChat(uid, senderName, groupName, selectedMembers);
      onClose();
      onOpenChatRow(groupRow);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create group');
    } finally {
      setBusyAction(false);
    }
  };

  const headerTitle =
    step === 'menu'
      ? isRtl
        ? 'بدء محادثة'
        : 'Start Conversation'
      : step === 'new_chat'
        ? isRtl
          ? 'محادثة جديدة'
          : 'New Chat'
        : step === 'new_contact'
          ? isRtl
            ? 'جهة اتصال جديدة'
            : 'New Contact'
          : isRtl
            ? 'مجموعة جديدة'
            : 'New Group';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <TouchableOpacity
        style={[styles.backdrop, { backgroundColor: palette.overlayBg }]}
        activeOpacity={1}
        onPress={onClose}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={[
            styles.sheet,
            step !== 'menu' && styles.tallSheet,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
          onPress={() => {}}
        >
          <View style={[styles.handle, { backgroundColor: palette.border }]} />

          <View style={[styles.header, { borderBottomColor: palette.borderSubtle }]}>
            {step !== 'menu' ? (
              <TouchableOpacity
                style={[styles.headerBackBtn, { backgroundColor: palette.inputBg }]}
                onPress={() => {
                  setErrorMsg(null);
                  setSavedSuccessContact(null);
                  setStep('menu');
                }}
              >
                <Text style={[styles.headerBackText, { color: palette.inkPrimary }]}>
                  {isRtl ? '→' : '←'}
                </Text>
              </TouchableOpacity>
            ) : (
              <View style={{ width: 34 }} />
            )}

            <Text style={[styles.headerTitle, { color: palette.inkPrimary }]}>{headerTitle}</Text>

            <TouchableOpacity
              style={[styles.headerBackBtn, { backgroundColor: palette.inputBg }]}
              onPress={onClose}
            >
              <Text style={[styles.headerCloseText, { color: palette.inkSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          {Boolean(errorMsg) && (
            <View style={[styles.errorBanner, { backgroundColor: palette.dangerSoft }]}>
              <Text style={[styles.errorText, { color: palette.danger }]}>{errorMsg}</Text>
            </View>
          )}

          {/* STEP 1: WhatsApp / Telegram Creation Hub */}
          {step === 'menu' && (
            <View style={styles.menuBody}>
              <TouchableOpacity
                style={[
                  styles.menuRow,
                  { backgroundColor: palette.surfaceTinted, borderColor: palette.primary },
                ]}
                onPress={() => setStep('new_chat')}
                activeOpacity={0.82}
              >
                <View style={[styles.menuIconWrap, { backgroundColor: palette.primary }]}>
                  <Text style={styles.menuIconGlyph}>💬</Text>
                </View>
                <View style={styles.menuTextCol}>
                  <Text style={[styles.menuTitle, { color: palette.inkPrimary }]}>
                    {isRtl ? 'محادثة جديدة' : 'New Chat'}
                  </Text>
                  <Text style={[styles.menuSub, { color: palette.inkSecondary }]}>
                    {isRtl
                      ? 'ابحث في جهات الاتصال أو دليل هلا لبدء الدردشة'
                      : 'Pick a contact or search Hala directory'}
                  </Text>
                </View>
                <Text style={[styles.chevron, { color: palette.primaryTintText }]}>›</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.menuRow,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
                onPress={() => setStep('new_contact')}
                activeOpacity={0.82}
              >
                <View style={[styles.menuIconWrap, { backgroundColor: '#1E293B' }]}>
                  <Text style={styles.menuIconGlyph}>👤+</Text>
                </View>
                <View style={styles.menuTextCol}>
                  <Text style={[styles.menuTitle, { color: palette.inkPrimary }]}>
                    {isRtl ? 'جهة اتصال جديدة' : 'New Contact'}
                  </Text>
                  <Text style={[styles.menuSub, { color: palette.inkSecondary }]}>
                    {isRtl
                      ? 'حفظ بالاسم ورقم الجوال أو معرف هلا'
                      : 'Save by name, phone number, or Hala ID'}
                  </Text>
                </View>
                <Text style={[styles.chevron, { color: palette.inkMuted }]}>›</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.menuRow,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
                onPress={() => setStep('new_group')}
                activeOpacity={0.82}
              >
                <View style={[styles.menuIconWrap, { backgroundColor: '#0F4C81' }]}>
                  <Text style={styles.menuIconGlyph}>👥</Text>
                </View>
                <View style={styles.menuTextCol}>
                  <Text style={[styles.menuTitle, { color: palette.inkPrimary }]}>
                    {isRtl ? 'مجموعة جديدة' : 'New Group'}
                  </Text>
                  <Text style={[styles.menuSub, { color: palette.inkSecondary }]}>
                    {isRtl
                      ? 'أنشئ مجموعة مشفرة مع عدة أصدقاء'
                      : 'Create an encrypted multi-member group'}
                  </Text>
                </View>
                <Text style={[styles.chevron, { color: palette.inkMuted }]}>›</Text>
              </TouchableOpacity>

              {onOpenQrScanner && (
                <TouchableOpacity
                  style={[
                    styles.menuRow,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                  onPress={() => {
                    onClose();
                    onOpenQrScanner();
                  }}
                  activeOpacity={0.82}
                >
                  <View style={[styles.menuIconWrap, { backgroundColor: '#0F766E' }]}>
                    <Text style={styles.menuIconGlyph}>📷</Text>
                  </View>
                  <View style={styles.menuTextCol}>
                    <Text style={[styles.menuTitle, { color: palette.inkPrimary }]}>
                      {isRtl ? 'مسح رمز QR لإضافة صديق' : 'Scan QR Code'}
                    </Text>
                    <Text style={[styles.menuSub, { color: palette.inkSecondary }]}>
                      {isRtl
                        ? 'وجّه الكاميرا لمسح رمز هلا وحفظ الرقم فوراً'
                        : 'Point camera at a Hala QR to save & chat instantly'}
                    </Text>
                  </View>
                  <Text style={[styles.chevron, { color: palette.inkMuted }]}>›</Text>
                </TouchableOpacity>
              )}

              {chats.length > 0 && (
                <View style={styles.recentWrap}>
                  <Text style={[styles.recentLabel, { color: palette.inkSecondary }]}>
                    {isRtl ? 'محادثات سريعة' : 'Recent Chats'}
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.recentChipsRow}>
                      {chats.slice(0, 8).map((c) => (
                        <TouchableOpacity
                          key={`rec_${c.id}`}
                          style={[
                            styles.recentChip,
                            { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                          ]}
                          onPress={() => {
                            onClose();
                            onOpenChatRow(c);
                          }}
                        >
                          <Text style={[styles.recentChipText, { color: palette.primaryTintText }]}>
                            {c.title}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </View>
              )}
            </View>
          )}

          {/* STEP 2A: New Chat Contact & Directory Picker */}
          {step === 'new_chat' && (
            <View style={styles.flexBody}>
              <View
                style={[
                  styles.searchBox,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
              >
                <HalaSearchIcon size={16} color={palette.inkMuted} />
                <TextInput
                  style={[
                    styles.searchInput,
                    { color: palette.inkPrimary },
                    isRtl && styles.rtlInput,
                  ]}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder={
                    isRtl
                      ? 'ابحث بالاسم، الهاتف، أو معرف هلا...'
                      : 'Search name, phone, or Hala ID...'
                  }
                  placeholderTextColor={palette.inkMuted}
                />
                {Boolean(searchQuery.trim()) && (
                  <TouchableOpacity
                    style={[styles.lookupPill, { backgroundColor: palette.primarySoft }]}
                    onPress={() => void handleLookupFromSearch()}
                    disabled={lookupPending}
                  >
                    <Text style={[styles.lookupPillText, { color: palette.primaryTintText }]}>
                      {lookupPending ? '...' : isRtl ? 'بحث ID' : 'Find ID'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.quickActionPills}>
                <TouchableOpacity
                  style={[
                    styles.inlineShortcutBtn,
                    { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                  ]}
                  onPress={() => setStep('new_group')}
                >
                  <Text style={[styles.inlineShortcutText, { color: palette.primaryTintText }]}>
                    👥 {isRtl ? 'مجموعة' : 'Group'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.inlineShortcutBtn,
                    { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                  ]}
                  onPress={() => setStep('new_contact')}
                >
                  <Text style={[styles.inlineShortcutText, { color: palette.primaryTintText }]}>
                    👤+ {isRtl ? 'جهة اتصال' : 'Contact'}
                  </Text>
                </TouchableOpacity>
                {onOpenQrScanner && (
                  <TouchableOpacity
                    style={[
                      styles.inlineShortcutBtn,
                      { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                    ]}
                    onPress={() => {
                      onClose();
                      onOpenQrScanner();
                    }}
                  >
                    <Text style={[styles.inlineShortcutText, { color: palette.primaryTintText }]}>
                      📷 {isRtl ? 'مسح QR' : 'Scan QR'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {loadingContacts ? (
                <View style={styles.centerState}>
                  <ActivityIndicator size="small" color={palette.primary} />
                </View>
              ) : (
                <FlatList
                  data={filteredContacts}
                  keyExtractor={(item) => item.id}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    <View style={styles.centerState}>
                      <Text style={[styles.emptyMsg, { color: palette.inkSecondary }]}>
                        {isRtl
                          ? 'لا توجد جهات اتصال مطابقة. أضف جهة اتصال جديدة!'
                          : 'No matching contacts yet. Tap New Contact to add one!'}
                      </Text>
                    </View>
                  }
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={[styles.contactRow, { borderBottomColor: palette.borderSubtle }]}
                      onPress={() => void handleOpenContactChat(item)}
                      disabled={busyAction}
                    >
                      {item.avatar_url ? (
                        <Image source={{ uri: item.avatar_url }} style={styles.contactAvatar} />
                      ) : (
                        <View style={[styles.contactAvatarBox, { backgroundColor: palette.primary }]}>
                          <Text style={styles.contactAvatarLetter}>
                            {(item.name || 'H').slice(0, 1).toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <View style={styles.contactMeta}>
                        <Text style={[styles.contactName, { color: palette.inkPrimary }]} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={[styles.contactSub, { color: palette.inkSecondary }]} numberOfLines={1}>
                          {item.phone || item.status || (isRtl ? 'مستخدم هلا' : 'Hala User')}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.badgePill,
                          {
                            backgroundColor:
                              item.registered === false ? palette.goldSoft : palette.primarySoft,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgePillText,
                            {
                              color:
                                item.registered === false
                                  ? palette.goldInk
                                  : palette.primaryTintText,
                            },
                          ]}
                        >
                          {item.registered === false
                            ? isRtl
                              ? 'دعوة'
                              : 'Invite'
                            : isRtl
                              ? 'دردشة'
                              : 'Chat'}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  )}
                />
              )}
            </View>
          )}

          {/* STEP 2B: New Contact Form */}
          {step === 'new_contact' && (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.formBody}>
              {savedSuccessContact ? (
                <View
                  style={[
                    styles.savedCard,
                    { backgroundColor: palette.surfaceTinted, borderColor: palette.primary },
                  ]}
                >
                  <Text style={[styles.savedTitle, { color: palette.primaryTintText }]}>
                    ✓ {isRtl ? 'تم حفظ جهة الاتصال' : 'Contact Saved'}
                  </Text>
                  <Text style={[styles.savedName, { color: palette.inkPrimary }]}>
                    {savedSuccessContact.name}
                  </Text>
                  {Boolean(savedSuccessContact.phone) && (
                    <Text style={[styles.savedSub, { color: palette.inkSecondary }]}>
                      {savedSuccessContact.phone}
                    </Text>
                  )}
                  <View style={styles.savedActionsRow}>
                    {savedSuccessContact.registered ? (
                      <TouchableOpacity
                        style={[styles.primaryCta, { backgroundColor: palette.primary }]}
                        onPress={() => void handleOpenContactChat(savedSuccessContact)}
                        disabled={busyAction}
                      >
                        <Text style={styles.primaryCtaText}>
                          {isRtl ? 'بدء المحادثة الآن' : 'Message Now'}
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.primaryCta, { backgroundColor: palette.primary }]}
                        onPress={() => {
                          void Share.share({
                            message: isRtl
                              ? `مرحباً ${savedSuccessContact.name}! حمل هلا شات وتواصل معي عبر المعرف: ${uid}`
                              : `Hi ${savedSuccessContact.name}! Join me on Hala Chat using my ID: ${uid}`,
                          }).catch(() => {});
                        }}
                      >
                        <Text style={styles.primaryCtaText}>
                          {isRtl ? 'إرسال دعوة لهلا' : 'Invite to Hala'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.secondaryCta, { backgroundColor: palette.inputBg }]}
                      onPress={() => {
                        setSavedSuccessContact(null);
                        setContactName('');
                        setContactPhone('');
                        setContactHalaId('');
                        setVerifiedPeer(null);
                      }}
                    >
                      <Text style={[styles.secondaryCtaText, { color: palette.inkPrimary }]}>
                        {isRtl ? 'إضافة آخر' : 'Add Another'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <>
                  {(onOpenQrScanner || onOpenMyQr) && (
                    <View style={styles.quickActionPills}>
                      {onOpenQrScanner && (
                        <TouchableOpacity
                          style={[
                            styles.inlineShortcutBtn,
                            { backgroundColor: palette.primarySoft, borderColor: palette.primary },
                          ]}
                          onPress={() => {
                            onClose();
                            onOpenQrScanner();
                          }}
                        >
                          <Text style={[styles.inlineShortcutText, { color: palette.primaryTintText }]}>
                            📷 {isRtl ? 'مسح رمز QR' : 'Scan QR Code'}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {onOpenMyQr && (
                        <TouchableOpacity
                          style={[
                            styles.inlineShortcutBtn,
                            { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                          ]}
                          onPress={() => {
                            onClose();
                            onOpenMyQr();
                          }}
                        >
                          <Text style={[styles.inlineShortcutText, { color: palette.primaryTintText }]}>
                            ▣ {isRtl ? 'رمزي الخاص' : 'My QR Code'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}

                  <Text style={[styles.fieldLabel, { color: palette.inkSecondary }]}>
                    {isRtl ? 'الاسم الكامل' : 'Full Name'}
                  </Text>
                  <TextInput
                    style={[
                      styles.formInput,
                      {
                        backgroundColor: palette.inputBg,
                        borderColor: palette.border,
                        color: palette.inkPrimary,
                      },
                      isRtl && styles.rtlInput,
                    ]}
                    value={contactName}
                    onChangeText={setContactName}
                    placeholder={isRtl ? 'مثال: سارة أحمد' : 'e.g. Sara Ahmed'}
                    placeholderTextColor={palette.inkMuted}
                    maxLength={80}
                  />

                  <Text style={[styles.fieldLabel, { color: palette.inkSecondary }]}>
                    {isRtl ? 'رقم الجوال' : 'Phone Number'}
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.dialChips}>
                      {DIAL_PREFIXES.map((code) => {
                        const active = dialCode === code;
                        return (
                          <TouchableOpacity
                            key={code}
                            style={[
                              styles.dialChip,
                              {
                                backgroundColor: active ? palette.primarySoft : palette.inputBg,
                                borderColor: active ? palette.primary : palette.border,
                              },
                            ]}
                            onPress={() => setDialCode(code)}
                          >
                            <Text
                              style={[
                                styles.dialChipText,
                                { color: active ? palette.primaryTintText : palette.inkSecondary },
                              ]}
                            >
                              {code}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>
                  <TextInput
                    style={[
                      styles.formInput,
                      {
                        backgroundColor: palette.inputBg,
                        borderColor: palette.border,
                        color: palette.inkPrimary,
                      },
                    ]}
                    value={contactPhone}
                    onChangeText={setContactPhone}
                    placeholder="501234567"
                    placeholderTextColor={palette.inkMuted}
                    keyboardType="phone-pad"
                    maxLength={22}
                  />

                  <Text style={[styles.fieldLabel, { color: palette.inkSecondary }]}>
                    {isRtl ? 'معرف هلا (اختياري للدردشة الفورية)' : 'Hala User ID (Optional for instant chat)'}
                  </Text>
                  <View style={styles.idVerifyRow}>
                    <TextInput
                      style={[
                        styles.formInput,
                        {
                          flex: 1,
                          backgroundColor: palette.inputBg,
                          borderColor: palette.border,
                          color: palette.inkPrimary,
                        },
                      ]}
                      value={contactHalaId}
                      onChangeText={(txt) => {
                        setContactHalaId(txt);
                        setVerifiedPeer(null);
                      }}
                      placeholder={isRtl ? 'الصق معرف المستخدم...' : 'Paste Hala user ID...'}
                      placeholderTextColor={palette.inkMuted}
                    />
                    <TouchableOpacity
                      style={[styles.verifyIdBtn, { backgroundColor: palette.primarySoft }]}
                      onPress={() => void handleVerifyHalaId()}
                      disabled={lookupPending || !contactHalaId.trim()}
                    >
                      <Text style={[styles.verifyIdText, { color: palette.primaryTintText }]}>
                        {lookupPending ? '...' : isRtl ? 'تحقق' : 'Check'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {verifiedPeer && (
                    <Text style={[styles.verifiedBanner, { color: palette.primaryTintText }]}>
                      ✓ {isRtl ? `مستخدم مؤكد: ${verifiedPeer.name}` : `Verified Hala user: ${verifiedPeer.name}`}
                    </Text>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.primaryCta,
                      { backgroundColor: palette.primary, marginTop: 8 },
                      busyAction && { opacity: 0.6 },
                    ]}
                    onPress={() => void handleSaveNewContact()}
                    disabled={busyAction}
                  >
                    {busyAction ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.primaryCtaText}>
                        {isRtl ? 'حفظ جهة الاتصال' : 'Save Contact'}
                      </Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          )}

          {/* STEP 2C: New Group Creator */}
          {step === 'new_group' && (
            <View style={styles.flexBody}>
              <TextInput
                style={[
                  styles.formInput,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.border,
                    color: palette.inkPrimary,
                  },
                  isRtl && styles.rtlInput,
                ]}
                value={groupName}
                onChangeText={setGroupName}
                placeholder={isRtl ? 'اسم المجموعة...' : 'Group name...'}
                placeholderTextColor={palette.inkMuted}
                maxLength={80}
              />

              {selectedMembers.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.selectedStrip}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {selectedMembers.map((m) => (
                    <TouchableOpacity
                      key={`sel_${m.id}`}
                      style={[
                        styles.selectedChip,
                        { backgroundColor: palette.primarySoft, borderColor: palette.primary },
                      ]}
                      onPress={() => toggleGroupMember(m)}
                    >
                      <Text style={[styles.selectedChipText, { color: palette.primaryTintText }]}>
                        {m.name} ✕
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <View
                style={[
                  styles.searchBox,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
              >
                <HalaSearchIcon size={16} color={palette.inkMuted} />
                <TextInput
                  style={[
                    styles.searchInput,
                    { color: palette.inkPrimary },
                    isRtl && styles.rtlInput,
                  ]}
                  value={groupSearch}
                  onChangeText={setGroupSearch}
                  placeholder={isRtl ? 'اختر الأعضاء...' : 'Search members to add...'}
                  placeholderTextColor={palette.inkMuted}
                />
              </View>

              <FlatList
                data={filteredContacts}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => {
                  const isSelected = selectedMembers.some((m) => m.id === item.id);
                  return (
                    <TouchableOpacity
                      style={[styles.contactRow, { borderBottomColor: palette.borderSubtle }]}
                      onPress={() => toggleGroupMember(item)}
                    >
                      <View style={[styles.contactAvatarBox, { backgroundColor: palette.primary }]}>
                        <Text style={styles.contactAvatarLetter}>
                          {(item.name || 'H').slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                      <View style={styles.contactMeta}>
                        <Text style={[styles.contactName, { color: palette.inkPrimary }]} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={[styles.contactSub, { color: palette.inkSecondary }]} numberOfLines={1}>
                          {item.phone || item.status || (isRtl ? 'مستخدم هلا' : 'Hala User')}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.checkCircle,
                          {
                            borderColor: isSelected ? palette.primary : palette.border,
                            backgroundColor: isSelected ? palette.primary : 'transparent',
                          },
                        ]}
                      >
                        {isSelected && <Text style={styles.checkMark}>✓</Text>}
                      </View>
                    </TouchableOpacity>
                  );
                }}
              />

              <TouchableOpacity
                style={[
                  styles.primaryCta,
                  { backgroundColor: palette.primary, marginTop: 10 },
                  (busyAction || !groupName.trim() || selectedMembers.length === 0) && {
                    opacity: 0.5,
                  },
                ]}
                onPress={() => void handleCreateGroupSubmit()}
                disabled={busyAction || !groupName.trim() || selectedMembers.length === 0}
              >
                {busyAction ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryCtaText}>
                    {isRtl
                      ? `إنشاء المجموعة (${selectedMembers.length})`
                      : `Create Group (${selectedMembers.length})`}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 26,
    maxHeight: '88%',
  },
  tallSheet: {
    height: '82%',
  },
  handle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    marginBottom: 12,
  },
  headerBackBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBackText: {
    fontSize: 18,
    fontWeight: '800',
  },
  headerCloseText: {
    fontSize: 15,
    fontWeight: '700',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  errorBanner: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    marginBottom: 10,
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  menuBody: {
    gap: 10,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  menuIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuIconGlyph: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  menuTextCol: {
    flex: 1,
  },
  menuTitle: {
    fontSize: 15.5,
    fontWeight: '800',
  },
  menuSub: {
    fontSize: 12,
    marginTop: 2,
  },
  chevron: {
    fontSize: 18,
    fontWeight: '800',
  },
  recentWrap: {
    marginTop: 6,
    gap: 8,
  },
  recentLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  recentChipsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  recentChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  recentChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  flexBody: {
    flex: 1,
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  rtlInput: {
    textAlign: 'right',
  },
  lookupPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  lookupPillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  quickActionPills: {
    flexDirection: 'row',
    gap: 8,
  },
  inlineShortcutBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  inlineShortcutText: {
    fontSize: 13,
    fontWeight: '700',
  },
  centerState: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  emptyMsg: {
    fontSize: 13.5,
    textAlign: 'center',
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  contactAvatar: {
    width: 44,
    height: 44,
    borderRadius: 15,
  },
  contactAvatarBox: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactAvatarLetter: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  contactMeta: {
    flex: 1,
  },
  contactName: {
    fontSize: 15,
    fontWeight: '700',
  },
  contactSub: {
    fontSize: 12,
    marginTop: 2,
  },
  badgePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  badgePillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  formBody: {
    gap: 10,
    paddingBottom: 20,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 4,
  },
  formInput: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14.5,
  },
  dialChips: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  dialChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  dialChipText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  idVerifyRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  verifyIdBtn: {
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifyIdText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  verifiedBanner: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  primaryCta: {
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryCtaText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  secondaryCta: {
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryCtaText: {
    fontSize: 14,
    fontWeight: '700',
  },
  savedCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 8,
  },
  savedTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  savedName: {
    fontSize: 19,
    fontWeight: '800',
  },
  savedSub: {
    fontSize: 13.5,
  },
  savedActionsRow: {
    marginTop: 8,
    gap: 8,
  },
  selectedStrip: {
    maxHeight: 40,
  },
  selectedChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  selectedChipText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkMark: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
});

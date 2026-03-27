package MusicBrainz::Server::Data::Role::CoreEntity;
use MooseX::Role::Parameterized;
use namespace::autoclean;

=head1 NAME

MusicBrainz::Server::Data::Role::CoreEntity - Common role bundle for
MusicBrainz core entities (Artist, Release, Recording, Work, etc.)

=head1 SYNOPSIS

    extends 'MusicBrainz::Server::Data::Entity';
    with 'MusicBrainz::Server::Data::Role::CoreEntity' => {
        type => 'artist',
    };

This composes: Relatable, GIDRedirect, Name, Annotation, Alias,
GIDEntityCache, DeleteAndLog, PendingEdits, LinksToEdit, Tag, Collection.

=cut

parameter 'type' => (
    isa => 'Str',
    required => 1,
);

role {
    my $p = shift;
    my $type = $p->type;

    with
        'MusicBrainz::Server::Data::Role::Relatable',
        'MusicBrainz::Server::Data::Role::GIDRedirect',
        'MusicBrainz::Server::Data::Role::Name',
        'MusicBrainz::Server::Data::Role::Annotation'    => { type => $type },
        'MusicBrainz::Server::Data::Role::Alias'          => { type => $type },
        'MusicBrainz::Server::Data::Role::GIDEntityCache',
        'MusicBrainz::Server::Data::Role::DeleteAndLog'   => { type => $type },
        'MusicBrainz::Server::Data::Role::PendingEdits'   => { table => $type },
        'MusicBrainz::Server::Data::Role::LinksToEdit'    => { table => $type },
        'MusicBrainz::Server::Data::Role::Tag'            => { type => $type },
        'MusicBrainz::Server::Data::Role::Collection';
};

1;

=head1 COPYRIGHT AND LICENSE

Copyright (C) 2024 MetaBrainz Foundation

This file is part of MusicBrainz, the open internet music database,
and is licensed under the GPL version 2, or (at your option) any
later version: http://www.gnu.org/licenses/gpl-2.0.txt

=cut
